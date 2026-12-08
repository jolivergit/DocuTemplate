import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { contentSnippets, projectPhases, proposalPhases, proposals, workspaceStandardPhases } from "@shared/schema";
import { scopeEditSchema, type PhaseScopeCopy } from "@shared/proposal-narrative";
import { lockProject, readPhases } from "./project-work";
import { proposalScopeLocked } from "./proposal-project-scope";
import { appendProposalEvent } from "./project-documents";
import { scopeCopyFromStandardPhase } from "./standard-phases";
import { AccessError, context } from "../workspace-context";
import { sanitizeScopeHtml } from "../services/scope-content";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Edit = ReturnType<typeof scopeEditSchema.parse>;
async function editedCopy(tx: Tx, input: Edit, previous: PhaseScopeCopy | null): Promise<PhaseScopeCopy> {
  if (input.standardPhaseId) {
    const [std] = await tx.select().from(workspaceStandardPhases).where(and(
      eq(workspaceStandardPhases.id, input.standardPhaseId),
      eq(workspaceStandardPhases.workspaceId, context().workspaceId),
    ));
    if (!std) throw new AccessError("Standard phase not found in this firm.", 404);
    const copy = scopeCopyFromStandardPhase(std);
    if (!copy) throw new AccessError(`"${std.name}" has no default scope wording yet. Add wording in Settings → Standard Phases first.`, 400);
    return copy;
  }
  if (input.snippetId) {
    const [snippet] = await tx.select().from(contentSnippets).where(and(
      eq(contentSnippets.id, input.snippetId), eq(contentSnippets.userId, context().userId),
    ));
    if (!snippet) throw new AccessError("Choose content from your own library.", 404);
    return { html: sanitizeScopeHtml(snippet.content), noNarrative: false,
      sourceTitle: snippet.title, sourceSnippetId: snippet.id, copiedAt: new Date().toISOString() };
  }
  if (input.noNarrative) return { html: "", noNarrative: true };
  return { ...previous, html: sanitizeScopeHtml(input.html ?? previous?.html ?? ""), noNarrative: false };
}

export async function saveProjectPhaseScope(leadId: number, phaseId: string, raw: unknown) {
  const input = scopeEditSchema.parse(raw);
  if (input.refreshFromProject) throw new AccessError("Choose a library passage or edit this phase's wording.", 400);
  return db.transaction(async tx => {
    await lockProject(tx, leadId);
    const [phase] = await tx.select().from(projectPhases).where(and(eq(projectPhases.id, phaseId), eq(projectPhases.leadId, leadId))).for("update");
    if (!phase) throw new AccessError("Phase not found.", 404);
    if (phase.version !== input.version) throw new AccessError("This phase changed. Reload before saving your wording again.", 409);
    const scopeCopy = await editedCopy(tx, input, phase.scopeCopy);
    await tx.update(projectPhases).set({
      scopeCopy,
      ...(input.standardPhaseId ? { standardPhaseId: input.standardPhaseId } : {}),
      version: sql`${projectPhases.version}+1`,
    }).where(eq(projectPhases.id, phase.id));
    return (await readPhases(tx, leadId)).find(p => p.id === phase.id)!;
  });
}

export async function saveProposalPhaseScope(proposalId: string, phaseId: string, raw: unknown) {
  const input = scopeEditSchema.parse(raw);
  if (input.snippetId) throw new AccessError("Choose library defaults on the project phase; edit this proposal's copy here.", 400);
  return db.transaction(async tx => {
    const [record] = await tx.select().from(proposals).where(eq(proposals.id, proposalId));
    if (!record) throw new AccessError("Document not found.", 404);
    await lockProject(tx, record.leadId);
    const [proposal] = await tx.select().from(proposals).where(eq(proposals.id, proposalId)).for("update");
    if (proposal.proposalType !== "Standard" || await proposalScopeLocked(tx, proposal))
      throw new AccessError("Issued scope is preserved. Create a new draft to change the wording.", 409);
    const [phase] = await tx.select().from(proposalPhases).where(and(
      eq(proposalPhases.proposalId, proposalId), eq(proposalPhases.id, phaseId),
    )).for("update");
    if (!phase) throw new AccessError("This phase is no longer selected. Reload the proposal.", 404);
    if (phase.scopeVersion !== input.version) throw new AccessError("This scope wording changed. Reload before saving your edits again.", 409);
    let scopeCopy: PhaseScopeCopy | null;
    if (input.refreshFromProject) {
      const [source] = phase.projectPhaseId ? await tx.select().from(projectPhases).where(and(
        eq(projectPhases.id, phase.projectPhaseId), eq(projectPhases.leadId, proposal.leadId),
      )) : [];
      if (!source) throw new AccessError("This proposal phase has no linked project phase.", 409);
      scopeCopy = source.scopeCopy;
    } else scopeCopy = await editedCopy(tx, input, phase.scopeCopy);
    await tx.update(proposalPhases).set({ scopeCopy, scopeVersion: sql`${proposalPhases.scopeVersion}+1` }).where(eq(proposalPhases.id, phase.id));
    await tx.update(proposals).set({ updatedAt: sql`CURRENT_TIMESTAMP` }).where(eq(proposals.id, proposal.id));
    await appendProposalEvent(tx, proposalId, "scope_updated");
  });
}

const reorderProposalPhasesSchema = z.object({
  phaseIds: z.array(z.string().min(1)).min(1),
});

export async function reorderProposalPhases(proposalId: string, raw: unknown) {
  const parsed = reorderProposalPhasesSchema.safeParse(raw);
  if (!parsed.success) throw new AccessError("Provide the complete list of phase IDs to reorder.", 400);
  const { phaseIds } = parsed.data;
  if (new Set(phaseIds).size !== phaseIds.length) {
    throw new AccessError("Duplicate phase IDs are not allowed.", 400);
  }
  return db.transaction(async tx => {
    const [record] = await tx.select().from(proposals).where(eq(proposals.id, proposalId));
    if (!record) throw new AccessError("Document not found.", 404);
    await lockProject(tx, record.leadId);
    const [proposal] = await tx.select().from(proposals).where(eq(proposals.id, proposalId)).for("update");
    if (proposal.proposalType !== "Standard" || await proposalScopeLocked(tx, proposal)) {
      throw new AccessError("Issued scope is preserved. Create a new draft to reorder phases.", 409);
    }
    const existing = await tx.select().from(proposalPhases).where(eq(proposalPhases.proposalId, proposalId)).for("update");
    const existingIds = new Set(existing.map((p) => p.id));
    if (existing.length !== phaseIds.length || phaseIds.some((id) => !existingIds.has(id))) {
      throw new AccessError("Phase list is out of date. Reload the proposal before reordering.", 400);
    }
    for (let index = 0; index < phaseIds.length; index++) {
      await tx.update(proposalPhases).set({ sortOrder: index }).where(eq(proposalPhases.id, phaseIds[index]));
    }
    await tx.update(proposals).set({ updatedAt: sql`CURRENT_TIMESTAMP` }).where(eq(proposals.id, proposal.id));
    await appendProposalEvent(tx, proposalId, "scope_updated");
    return { phaseIds };
  });
}
