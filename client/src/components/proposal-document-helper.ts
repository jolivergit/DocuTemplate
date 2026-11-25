import { apiRequest, getActiveWorkspaceId, queryClient } from "@/lib/queryClient";
import type { ProposalTemplateFields } from "@shared/proposal-template-fields";

/** Prime Doc Builder with a transient snapshot of the saved proposal's source fields. */
export async function loadProposalDocument(proposalId: string, projectName: string): Promise<void> {
  // Retained for callers compiled against the original helper signature.
  void projectName;
  const workspaceId = getActiveWorkspaceId();
  const assertSameWorkspace = () => {
    if (getActiveWorkspaceId() !== workspaceId) {
      throw new Error("The active firm changed while preparing this document. Please retry.");
    }
  };
  const fields = await apiRequest<ProposalTemplateFields>("GET", `/api/proposals/${proposalId}/template-fields`);
  assertSameWorkspace();
  queryClient.setQueryData(["/api/proposals", proposalId, "template-fields"], fields);
}
