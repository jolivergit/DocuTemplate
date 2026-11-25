import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { docs_v1, drive_v3 } from "googleapis";
import { parseTemplate, generateDocument } from "./doc-generation";
import { importHtmlContent } from "./google-docs";
import { PROPOSAL_SOURCE_FIELD_PREFIX } from "@shared/proposal-template-fields";
import { storage } from "../storage";

test("explicit empty project scope clears its table placeholder without reading old personal table data", async () => {
  const readField = storage.getFieldValueByName;
  storage.getFieldValueByName = async () => assert.fail("must not read old personal table data");
  try {
    for (const [tag, data] of [["proposal_phases_table", "_proposal_phases_json"], ["additional_services_table", "_additional_services_json"]]) {
      const requests: any[] = [];
      const docs = { documents: { batchUpdate: async ({ requestBody }: any) => { requests.push(...requestBody.requests); return { data: {} }; } } } as unknown as docs_v1.Docs;
      const drive = { files: { copy: async () => ({ data: { id: "empty-copy" } }) } } as unknown as drive_v3.Drive;
      await generateDocument("no-live-user", { templateId: "s", templateName: "t", outputName: "o", sectionOrder: [],
        tagMappings: [{ tagName: tag, tagType: "field", fieldValueId: `${PROPOSAL_SOURCE_FIELD_PREFIX}${tag}`, customContent: null, snippetId: null }] },
      docs, drive, { [tag]: "", [data]: "[]" });
      assert(requests.some(request => request.replaceAllText?.containsText.text === `{{${tag}}}` && request.replaceAllText.replaceText === ""));
      assert(!requests.some(request => request.insertTable));
    }
  } finally { storage.getFieldValueByName = readField; }
});

test("saved rich content resolves phase fields automatically and retains its formatting", async () => {
  const readSnippet = storage.getContentSnippetById, incrementUsage = storage.incrementSnippetUsage;
  const requests: any[] = [];
  let uses = 0;
  storage.getContentSnippetById = async () => ({ id: "snippet", content: "<p><strong>Timeline:</strong> {{construction_administration_timeline}} duration (estimated). {{project_name}}</p>" }) as any;
  storage.incrementSnippetUsage = async () => { uses++; };
  try {
    const docs = { documents: {
      get: async ({ documentId }: any) => {
        assert.equal(documentId, "rich-copy");
        return { data: { body: { content: [{ paragraph: { elements: [{ startIndex: 1, textRun: { content: "<<scope>>" } }] } }] } } };
      },
      batchUpdate: async ({ documentId, requestBody }: any) => {
        assert.equal(documentId, "rich-copy"); requests.push(...requestBody.requests); return { data: {} };
      },
    } } as unknown as docs_v1.Docs;
    const drive = { files: { copy: async () => ({ data: { id: "rich-copy" } }) } } as unknown as drive_v3.Drive;
    await generateDocument("no-live-user", { templateId: "source", templateName: "Example", outputName: "Example", sectionOrder: [],
      tagMappings: [{ tagName: "scope", tagType: "content", snippetId: "snippet", customContent: null, fieldValueId: null }] },
    docs, drive, { construction_administration_timeline: "6 weeks", project_name: "<b>Client</b> & Co" });
    const rendered = requests.filter(request => request.insertText).map(request => request.insertText.text).join("");
    assert.match(rendered, /Timeline: 6 weeks duration \(estimated\)/);
    assert(rendered.includes("<b>Client</b> & Co"));
    assert(requests.some(request => request.updateTextStyle?.textStyle?.bold === true));
    assert.equal(uses, 1);
  } finally {
    storage.getContentSnippetById = readSnippet;
    storage.incrementSnippetUsage = incrementUsage;
  }
});

test("proposal source fields resolve in content without separate field mappings and manual overrides win", async () => {
  const requests: any[] = [];
  let copies = 0;
  const docs = { documents: { batchUpdate: async ({ requestBody }: any) => { requests.push(...requestBody.requests); return { data: {} }; } } } as unknown as docs_v1.Docs;
  const drive = { files: { copy: async () => { copies++; return { data: { id: "source-copy" } }; } } } as unknown as drive_v3.Drive;
  const generated = await generateDocument("no-live-user", {
    templateId: "source", templateName: "Example", outputName: "Example", sectionOrder: [],
    tagMappings: [
      { tagName: "scope", tagType: "content", customContent: "Timeline: {{construction_administration_timeline}} duration (estimated). {{project_name}}", snippetId: null, fieldValueId: null },
      { tagName: "project_name", tagType: "field", customContent: "Custom project label", snippetId: null, fieldValueId: null },
    ],
  }, docs, drive, { construction_administration_timeline: "8–10 weeks", project_name: "Saved name", unused_private_field: "Not used" });
  assert.equal(copies, 1);
  assert.match(JSON.stringify(requests), /Timeline: 8–10 weeks duration \(estimated\)\. Custom project label/);
  assert.equal((generated.inputs?.fields as any).construction_administration_timeline, "8–10 weeks");
  assert(!Object.hasOwn(generated.inputs?.fields as object, "unused_private_field"));
  assert(!JSON.stringify(requests).includes("Not used"), "does not send unused source fields to Google");
});

test("a removed or ambiguous source field fails before copying; valid source IDs resolve without personal bank reads", async () => {
  let copies = 0;
  const requests: any[] = [];
  const docs = { documents: { batchUpdate: async ({ requestBody }: any) => { requests.push(...requestBody.requests); return { data: {} }; } } } as unknown as docs_v1.Docs;
  const drive = { files: { copy: async () => { copies++; return { data: { id: "source-copy" } }; } } } as unknown as drive_v3.Drive;
  const request = { templateId: "source", templateName: "Example", outputName: "Example", sectionOrder: [],
    tagMappings: [{ tagName: "duration", tagType: "field" as const, customContent: null, snippetId: null,
      fieldValueId: `${PROPOSAL_SOURCE_FIELD_PREFIX}construction_administration_timeline` }] };
  await assert.rejects(() => generateDocument("no-live-user", request, docs, drive, {}), /no longer available/);
  assert.equal(copies, 0);
  await generateDocument("no-live-user", request, docs, drive, { construction_administration_timeline: "6 weeks" });
  assert.equal(copies, 1); assert.match(JSON.stringify(requests), /6 weeks/);
});

test("missing source values are blank, unknown tokens remain visible, and inserted text cannot create HTML formatting", async () => {
  const requests: any[] = [];
  const docs = { documents: { batchUpdate: async ({ requestBody }: any) => { requests.push(...requestBody.requests); return { data: {} }; } } } as unknown as docs_v1.Docs;
  const drive = { files: { copy: async () => ({ data: { id: "source-copy" } }) } } as unknown as drive_v3.Drive;
  await generateDocument("no-live-user", { templateId: "s", templateName: "t", outputName: "o", sectionOrder: [],
    tagMappings: [{ tagName: "scope", tagType: "content", customContent: "{{empty}} / {{unknown}} / {{project_name}}", snippetId: null, fieldValueId: null }] },
  docs, drive, { empty: "", project_name: "<b>Not markup</b> & Client" });
  const result = JSON.stringify(requests);
  assert(result.includes("{{unknown}}"));
  assert(result.includes("<b>Not markup</b> & Client"), "source text remains literal rather than interpreted HTML");
  assert(!result.includes("{{empty}}"));
});

test("selected template is read, copied, and only the new document is edited", async () => {
  const reads: string[] = [];
  const edits: string[] = [];
  const copies: string[] = [];
  const docs = { documents: {
    get: async ({ documentId }: { documentId: string }) => {
      reads.push(documentId);
      return { data: { title: "Selected template", body: { content: [
        { paragraph: { elements: [{ textRun: { content: "{{project_name}}\n" } }] } },
      ] } } };
    },
    batchUpdate: async ({ documentId, requestBody }: { documentId: string; requestBody: { requests: unknown[] } }) => {
      edits.push(documentId);
      assert.match(JSON.stringify(requestBody), /Studio test project/);
      return { data: {} };
    },
  } } as unknown as docs_v1.Docs;
  const drive = { files: {
    copy: async ({ fileId }: { fileId: string }) => {
      copies.push(fileId);
      return { data: { id: "app-created-copy" } };
    },
  } } as unknown as drive_v3.Drive;
  const template = await parseTemplate("picker-selected-template", docs);
  assert.equal(template.allTags[0].name, "project_name");
  const generated = await generateDocument("unused-test-user", {
    templateId: template.documentId,
    templateName: template.documentName,
    outputName: "Test document",
    tagMappings: [{ tagName: "project_name", tagType: "field", customContent: "Studio test project" }],
    sectionOrder: [],
  }, docs, drive);
  assert.deepEqual(reads, ["picker-selected-template"]);
  assert.deepEqual(copies, ["picker-selected-template"]);
  assert.deepEqual(edits, ["app-created-copy"]);
  assert.equal(generated.documentUrl, "https://docs.google.com/document/d/app-created-copy/edit");
  assert.deepEqual(generated.inputs?.fields, { project_name: "Studio test project" });
  assert.deepEqual(generated.inputs?.phases, []);
});

for (const fail of [false, true]) {
  test(`HTML import cleans up its own temporary file ${fail ? "after an error" : "after success"}`, async () => {
    const deleted: string[] = [];
    const created: string[] = [];
    const edited: string[] = [];
    const drive = { files: {
      create: async ({ requestBody }: { requestBody: { mimeType: string } }) => {
        created.push(requestBody.mimeType);
        return { data: { id: "app-created-temp" } };
      },
      delete: async ({ fileId }: { fileId: string }) => { deleted.push(fileId); return { data: {} }; },
    } } as unknown as drive_v3.Drive;
    const docs = { documents: {
      get: async ({ documentId }: { documentId: string }) => {
        assert.equal(documentId, "app-created-temp");
        return { data: { body: { content: [
          { paragraph: { elements: [{ textRun: { content: "Imported text\n", textStyle: { bold: true } } }] } },
        ] } } };
      },
      batchUpdate: async ({ documentId }: { documentId: string }) => {
        edited.push(documentId);
        if (fail) throw new Error("simulated Google failure");
        return { data: {} };
      },
    } } as unknown as docs_v1.Docs;
    const result = importHtmlContent(drive, docs, "<b>Imported text</b>", "app-created-output", 1);
    if (fail) await assert.rejects(result, /simulated Google failure/);
    else assert.ok((await result).insertedLength > 0);
    assert.deepEqual(created, ["application/vnd.google-apps.document"]);
    assert.deepEqual(deleted, ["app-created-temp"]);
    assert.ok(edited.every(id => id === "app-created-output"));
  });
}
