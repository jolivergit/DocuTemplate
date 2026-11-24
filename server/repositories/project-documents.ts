import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  users, proposals, proposalPhases, proposalFeeLines, proposalAdditionalLineItems,
  proposalDocumentEvents, type ProposalDocumentEvent,
} from "@shared/schema";
import type { GeneratedProposalDocument } from "@shared/project-documents";
import { AccessError, context } from "../workspace-context";
import { verifyLeadOwnership } from "./leads";
import { lockProject } from "./project-work";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function proposalSnapshot(tx: Tx, id: string): Promise<Record<string, unknown>> {
  const [record] = await tx.select().from(proposals).where(eq(proposals.id, id));
  const phases = await tx.select().from(proposalPhases).where(eq(proposalPhases.proposalId, id)).orderBy(proposalPhases.sortOrder);
  const fees = phases.length ? await tx.select().from(proposalFeeLines).where(inArray(proposalFeeLines.phaseId, phases.map(p => p.id))).orderBy(proposalFeeLines.sortOrder) : [];
  const additionalLineItems = await tx.select().from(proposalAdditionalLineItems).where(eq(proposalAdditionalLineItems.proposalId, id)).orderBy(proposalAdditionalLineItems.sortOrder);
  return { ...record, phases: phases.map(p => ({ ...p, feeLines: fees.filter(f => f.phaseId === p.id) })), additionalLineItems };
}

export async function appendProposalEvent(tx: Tx, id: string, kind: ProposalDocumentEvent["kind"], fromStatus?: string | null, toStatus?: string | null) {
  const [actor] = await tx.select({ name: users.name }).from(users).where(eq(users.id, context().userId));
  await tx.insert(proposalDocumentEvents).values({
    proposalId: id, kind, actorName: actor?.name || "Former user",
    fromStatus, toStatus, snapshot: await proposalSnapshot(tx, id),
  });
}

async function accessibleProposal(userId: string, id: string) {
  const [record] = await db.select().from(proposals).where(eq(proposals.id, id));
  if (!record || !await verifyLeadOwnership(userId, record.leadId)) throw new AccessError("Document not found.", 404);
  return record;
}

export async function getProposalHistory(userId: string, id: string) {
  await accessibleProposal(userId, id);
  return db.select().from(proposalDocumentEvents).where(eq(proposalDocumentEvents.proposalId, id))
    .orderBy(desc(proposalDocumentEvents.createdAt), desc(proposalDocumentEvents.id));
}

export async function recordGeneratedProposalDocument(userId: string, id: string, input: GeneratedProposalDocument) {
  const record = await accessibleProposal(userId, id);
  return db.transaction(async tx => {
    // Same lock order as financial writers; source snapshots are evidence only.
    await lockProject(tx, record.leadId);
    const [current] = await tx.select().from(proposals).where(eq(proposals.id, id)).for("update");
    if (!current) throw new AccessError("Document not found.", 404);
    const [actor] = await tx.select({ name: users.name }).from(users).where(eq(users.id, userId));
    const [event] = await tx.insert(proposalDocumentEvents).values({
      proposalId: id, kind: "generated", actorName: actor?.name || "Former user",
      documentId: input.documentId, docUrl: input.docUrl,
      outputName: input.outputName, templateName: input.templateName,
      snapshot: { ...input.snapshot, templateId: input.templateId },
    }).onConflictDoNothing().returning();
    if (event) {
      if (current.docUrl && current.docUrl !== input.docUrl) {
        const [alreadyRecorded] = await tx.select({ id: proposalDocumentEvents.id }).from(proposalDocumentEvents)
          .where(and(eq(proposalDocumentEvents.proposalId, id), eq(proposalDocumentEvents.docUrl, current.docUrl))).limit(1);
        if (!alreadyRecorded) {
          await tx.insert(proposalDocumentEvents).values({
            proposalId: id, kind: "updated", actorName: actor?.name || "Former user",
            docUrl: current.docUrl, outputName: "Previously linked document",
            snapshot: { retainedLink: true },
          });
        }
      }
      await tx.update(proposals).set({ docUrl: input.docUrl, updatedAt: sql`CURRENT_TIMESTAMP` }).where(eq(proposals.id, id));
      return event;
    }
    // An old retry must neither duplicate history nor replace a newer link.
    const [prior] = await tx.select().from(proposalDocumentEvents).where(and(
      eq(proposalDocumentEvents.proposalId, id), eq(proposalDocumentEvents.documentId, input.documentId),
    ));
    return prior;
  });
}
