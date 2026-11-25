import type { GenerateDocumentRequestType, ProposalWithPhases } from "@shared/schema";
import type { GeneratedProposalDocument } from "@shared/project-documents";
import type { GenerateDocumentResult } from "./doc-generation";
import { AccessError } from "../workspace-context";

interface Dependencies {
  findProposal: (id: string) => Promise<ProposalWithPhases | undefined>;
  generate: (proposal: ProposalWithPhases | null) => Promise<GenerateDocumentResult>;
  record: (id: string, input: GeneratedProposalDocument) => Promise<unknown>;
}

/** Google creation and database recording cannot share a transaction. */
export async function generateProjectDocument(request: GenerateDocumentRequestType, deps: Dependencies) {
  const proposal = request.proposalId ? await deps.findProposal(request.proposalId) : null;
  if (request.proposalId && !proposal) throw new AccessError("Document not found.", 404);
  const result = await deps.generate(proposal || null);
  const link = { documentId: result.documentId, documentUrl: result.documentUrl };
  if (!proposal) return link;
  const generationRecord: GeneratedProposalDocument = {
    documentId: result.documentId, docUrl: result.documentUrl,
    outputName: request.outputName, templateId: request.templateId, templateName: request.templateName,
    snapshot: { proposal, inputs: result.inputs || {} },
  };
  try {
    await deps.record(proposal.id, generationRecord);
    return { ...link, proposalRecorded: true };
  } catch {
    // Preserve the successfully created copy and its original inputs so retry
    // records that copy, rather than silently generating a second document.
    return {
      ...link, proposalRecorded: false, generationRecord,
      recordError: "The document was created, but its project record could not be saved. Retry saving the link without generating another document.",
    };
  }
}
