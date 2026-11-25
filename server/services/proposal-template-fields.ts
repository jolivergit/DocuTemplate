import type { ProposalWithPhases } from "@shared/schema";
import { buildProposalTemplateFields } from "@shared/proposal-template-fields";
import { storage } from "../storage";
import { getProjectTeam } from "../project-team";
import { AccessError } from "../workspace-context";

export async function getProposalTemplateFields(userId: string, proposal: ProposalWithPhases) {
  const [project, profile, team] = await Promise.all([
    storage.getLeadById(userId, proposal.leadId), storage.getMyProfile(userId), getProjectTeam(proposal.leadId),
  ]);
  if (!project) throw new AccessError("Project not found.", 404);
  return buildProposalTemplateFields(proposal, project, profile, team);
}
