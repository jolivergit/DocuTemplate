import { z } from "zod";

// Generated links can be retried without making a second copy of the template.
export const generatedProposalDocumentSchema = z.object({
  documentId: z.string().regex(/^[\w-]{1,300}$/),
  docUrl: z.string().url(),
  outputName: z.string().trim().min(1).max(500),
  templateId: z.string().min(1).max(300),
  templateName: z.string().max(500),
  snapshot: z.record(z.unknown()),
}).strict().refine(value =>
  value.docUrl === `https://docs.google.com/document/d/${value.documentId}/edit`,
  { message: "The generated Google Docs link does not match its document ID.", path: ["docUrl"] },
);

export type GeneratedProposalDocument = z.infer<typeof generatedProposalDocumentSchema>;
