import { test } from "node:test";
import assert from "node:assert/strict";
import { generateProjectDocument } from "./project-document-generation";
import { generatedProposalDocumentSchema } from "@shared/project-documents";
import type { ProposalWithPhases } from "@shared/schema";

const proposal = { id: "proposal-one", name: "Practice offer", status: "Draft", phases: [] } as unknown as ProposalWithPhases;
const request = { proposalId: proposal.id, templateId: "template-one", templateName: "Practice template", outputName: "Practice offer", tagMappings: [], sectionOrder: [] };
const generated = { documentId: "generated-copy", documentUrl: "https://docs.google.com/document/d/generated-copy/edit", inputs: { fields: { proposal_total: "$500" } } };

test("foreign or unavailable source is rejected before any Google copy is created", async () => {
  let copied = false;
  await assert.rejects(() => generateProjectDocument(request, {
    findProposal: async () => undefined,
    generate: async () => { copied = true; return generated; },
    record: async () => assert.fail("must not record"),
  }), /Document not found/);
  assert.equal(copied, false);
});

test("recording failure preserves the copy and exact original inputs in a valid retry payload", async () => {
  let copies = 0;
  const result = await generateProjectDocument(request, {
    findProposal: async () => proposal,
    generate: async () => { copies++; return generated; },
    record: async () => { throw Error("Database temporarily unavailable"); },
  });
  assert.equal(result.documentUrl, generated.documentUrl);
  assert("generationRecord" in result && result.generationRecord);
  const retry = generatedProposalDocumentSchema.parse(result.generationRecord);
  assert.equal(retry.documentId, generated.documentId);
  assert.deepEqual(retry.snapshot, { proposal, inputs: generated.inputs });
  assert.equal(result.proposalRecorded, false);
  assert.equal(copies, 1);
});

test("successful generation records once and does not expose internal source inputs in the response", async () => {
  let recorded = 0;
  const result = await generateProjectDocument(request, {
    findProposal: async () => proposal, generate: async () => generated,
    record: async (id, input) => { recorded++; assert.equal(id, proposal.id); assert.equal(input.docUrl, generated.documentUrl); },
  });
  assert.deepEqual(result, { documentId: generated.documentId, documentUrl: generated.documentUrl, proposalRecorded: true });
  assert.equal(recorded, 1);
});

test("standalone generation does not read or change a project document", async () => {
  const result = await generateProjectDocument({ ...request, proposalId: undefined }, {
    findProposal: async () => assert.fail("must not read proposal"),
    record: async () => assert.fail("must not record proposal"),
    generate: async () => generated,
  });
  assert.deepEqual(result, { documentId: generated.documentId, documentUrl: generated.documentUrl });
});

test("a Google generation failure never records a successful version", async () => {
  await assert.rejects(() => generateProjectDocument(request, {
    findProposal: async () => proposal, generate: async () => { throw Error("Google denied access"); },
    record: async () => assert.fail("must not record"),
  }), /Google denied access/);
});
