import { and, eq } from "drizzle-orm";
import { projectPhases, workspaceStandardPhases, type ProposalWithPhases } from "@shared/schema";
import { buildProposalLogoMap, buildProposalTemplateFields } from "@shared/proposal-template-fields";
import { db } from "../db";
import { storage } from "../storage";
import { getProjectTeam } from "../project-team";
import { scopeCopyFromStandardPhase } from "../repositories/standard-phases";
import { AccessError, context } from "../workspace-context";

async function withStandardPhaseDefaults(proposal: ProposalWithPhases): Promise<ProposalWithPhases> {
  if (proposal.proposalType !== "Standard") return proposal;
  if (proposal.status !== "Draft" && proposal.status !== "Revision") return proposal;
  const needsResolution = proposal.phases.some(
    (phase) => !phase.scopeCopy?.noNarrative && !phase.scopeCopy?.html?.trim(),
  );
  if (!needsResolution) return proposal;

  const { workspaceId } = context();
  const [projPhases, stdPhases] = await Promise.all([
    db.select().from(projectPhases).where(eq(projectPhases.leadId, proposal.leadId)),
    db.select().from(workspaceStandardPhases).where(
      and(eq(workspaceStandardPhases.workspaceId, workspaceId), eq(workspaceStandardPhases.archived, false)),
    ),
  ]);
  if (stdPhases.length === 0) return proposal;

  const projById = new Map(projPhases.map((p) => [p.id, p]));
  const stdById = new Map(stdPhases.map((s) => [s.id, s]));

  const resolvedPhases = proposal.phases.map((phase) => {
    if (phase.scopeCopy?.noNarrative || phase.scopeCopy?.html?.trim()) return phase;

    // 1. Prefer stable standardPhaseId linked on the parent project phase.
    const parent = phase.projectPhaseId ? projById.get(phase.projectPhaseId) : undefined;
    if (parent?.standardPhaseId) {
      const linked = stdById.get(parent.standardPhaseId);
      const copy = linked ? scopeCopyFromStandardPhase(linked) : null;
      if (copy) return { ...phase, scopeCopy: copy };
    }

    // 2. For older unlinked phases, fall back to a unique active Standard Phase with the same name.
    const key = phase.name.trim().toLowerCase();
    const matches = stdPhases.filter((s) => s.name.trim().toLowerCase() === key);
    if (matches.length === 1) {
      const copy = scopeCopyFromStandardPhase(matches[0]);
      if (copy) return { ...phase, scopeCopy: copy };
    }

    return phase;
  });

  return { ...proposal, phases: resolvedPhases };
}

export async function getProposalTemplateContext(userId: string, proposal: ProposalWithPhases) {
  const [resolvedProposal, project, profile, team, personalFields] = await Promise.all([
    withStandardPhaseDefaults(proposal),
    storage.getLeadById(userId, proposal.leadId),
    storage.getMyProfile(userId),
    getProjectTeam(proposal.leadId),
    storage.getFieldValues(userId),
  ]);
  if (!project) throw new AccessError("Project not found.", 404);
  const protectedNames = personalFields.map(field => field.name);
  return {
    templateFields: buildProposalTemplateFields(resolvedProposal, project, profile, team, new Date(), protectedNames),
    logoMap: buildProposalLogoMap(project, profile, protectedNames),
  };
}

export async function getProposalTemplateFields(userId: string, proposal: ProposalWithPhases) {
  const { templateFields } = await getProposalTemplateContext(userId, proposal);
  return templateFields;
}
