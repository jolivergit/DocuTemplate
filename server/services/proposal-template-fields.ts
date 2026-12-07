import type { ProposalWithPhases } from "@shared/schema";
import { buildProposalLogoMap, buildProposalTemplateFields } from "@shared/proposal-template-fields";
import { storage } from "../storage";
import { getProjectTeam } from "../project-team";
import { AccessError } from "../workspace-context";

export async function getProposalTemplateContext(userId: string, proposal: ProposalWithPhases) {
  const [project, profile, team, personalFields] = await Promise.all([
    storage.getLeadById(userId, proposal.leadId), storage.getMyProfile(userId), getProjectTeam(proposal.leadId),
    storage.getFieldValues(userId),
  ]);
  if (!project) throw new AccessError("Project not found.", 404);
  const protectedNames = personalFields.map(field => field.name);
  return {
    templateFields: buildProposalTemplateFields(proposal, project, profile, team, new Date(), protectedNames),
    logoMap: buildProposalLogoMap(project, profile, protectedNames),
  };
}

export async function getProposalTemplateFields(userId: string, proposal: ProposalWithPhases) {
  const { templateFields } = await getProposalTemplateContext(userId, proposal);
  return templateFields;
}
