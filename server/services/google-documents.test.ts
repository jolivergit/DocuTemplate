import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { docs_v1, drive_v3 } from "googleapis";
import { parseTemplate, generateDocument } from "./doc-generation";
import { importHtmlContent } from "./google-docs";
import { PROPOSAL_SOURCE_FIELD_PREFIX } from "@shared/proposal-template-fields";
import { storage } from "../storage";
import { withBuiltinAliases } from "@shared/builtin-template-tags";
import { buildScheduleTable } from "./proposal-schedule-table";
import { scheduleStructureRequests, scheduleTextRequests } from "./proposal-schedule-format";

test("explicit empty project scope clears its table placeholder without reading old personal table data", async () => {
  const readField = storage.getFieldValueByName;
  storage.getFieldValueByName = async () => assert.fail("must not read old personal table data");
  try {
    for (const [tag, data] of [["proposal_phases_table", "_proposal_phases_json"], ["fees_table", "_proposal_phases_json"],
      ["proposal_schedule_table", "_proposal_phases_json"], ["schedule_table", "_proposal_phases_json"],
      ["additional_services_table", "_additional_services_json"], ["as_table", "_additional_services_json"]]) {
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

test("nonempty compact and legacy table tags insert the same rows instead of scalar replacement", async () => {
  for (const [tag, jsonName, rows, expected] of [
    ["fees_table", "_proposal_phases_json", [{ phase: "Administration", timeline: "6 weeks", consultant: "Design", feeType: "Fixed", amount: "150" }], "Administration (6 weeks)"],
    ["proposal_phases_table", "_proposal_phases_json", [{ phase: "Administration", timeline: "6 weeks", consultant: "Design", feeType: "Fixed", amount: "150" }], "Administration (6 weeks)"],
    ["as_table", "_additional_services_json", [{ description: "Extra site visit", amount: "150" }], "Extra site visit"],
    ["additional_services_table", "_additional_services_json", [{ description: "Extra site visit", amount: "150" }], "Extra site visit"],
  ] as const) {
    const requests: any[] = [];
    let dimensions = { rows: 0, columns: 0 };
    const docs = { documents: {
      batchUpdate: async ({ requestBody }: any) => {
        requests.push(...requestBody.requests);
        for (const request of requestBody.requests) if (request.insertTable) dimensions = request.insertTable;
        return { data: {} };
      },
      get: async () => ({ data: { body: { content: [
        { paragraph: { elements: [{ startIndex: 1, textRun: { content: `{{${tag}}}` } }] } },
        { table: { tableRows: Array.from({ length: dimensions.rows }, (_, row) => ({
          tableCells: Array.from({ length: dimensions.columns }, (_, col) => ({
            content: [{ startIndex: 100 + row * 30 + col * 3 }],
          })),
        })) } },
      ] } } }),
    } } as unknown as docs_v1.Docs;
    const drive = { files: { copy: async () => ({ data: { id: "new-table-copy" } }) } } as unknown as drive_v3.Drive;
    await generateDocument("sample", { templateId: "original", templateName: "Example", outputName: "Example", sectionOrder: [],
      tagMappings: [{ tagName: tag, tagType: "field", fieldValueId: `${PROPOSAL_SOURCE_FIELD_PREFIX}${tag}`, customContent: null, snippetId: null }],
    }, docs, drive, { [tag]: "", [jsonName]: JSON.stringify(rows) });
    assert.equal(requests.filter(request => request.insertTable).length, 1, tag);
    assert(requests.some(request => request.insertText?.text === expected), tag);
    assert(!requests.some(request => request.replaceAllText?.containsText.text === `{{${tag}}}`), tag);
  }
});

test("schedule layout groups phases and totals the example's consultant fees without summing durations", () => {
  const rows = [
    ["Planning", "2 weeks", "900", null],
    ["Design Development", "3 weeks", "3000", null],
    ["Documentation", "4 weeks", "8000", "8000"],
    ["Permit Submission", "8–12 weeks (est.)", "1400", null],
    ["Construction Administration", "12 weeks (est.)", "5700", "4250"],
  ].flatMap(([phase, timeline, design, engineering], index) => [
    { phaseId: `${index}`, phase: phase!, timeline, consultant: "Interior Design", feeType: "Fixed", amount: design },
    ...(engineering ? [{ phaseId: `${index}`, phase: phase!, timeline, consultant: "MEP & FP", feeType: "Fixed", amount: engineering }] : []),
  ]);
  const grid = buildScheduleTable(rows, "29–33 weeks");
  assert.deepEqual(grid[0], ["Process Phase", "Fees", "", "Duration"]);
  assert.deepEqual(grid[1], ["", "Interior Design", "MEP & FP", ""]);
  assert.equal(grid.length, 9);
  assert.deepEqual(grid[4], ["Documentation", "$8,000", "$8,000", "4 weeks"]);
  assert.deepEqual(grid.at(-2), ["Total", "$19,000", "$12,250", "29–33 weeks"]);
  assert.deepEqual(grid.at(-1), ["Lump Sum Fee", "$31,250", "", ""]);
  assert.equal(grid[2][2], "—", "an absent consultant fee is not a missing fixed amount");
});

test("schedule keeps missing amounts incomplete and hourly rates outside fixed totals", () => {
  const grid = buildScheduleTable([
    { phase: "Design", consultant: "Studio", timeline: null, feeType: "Fixed", amount: "100.25" },
    { phase: "Design", consultant: "Studio", feeType: "Fixed", amount: "0" },
    { phase: "Design", consultant: "Studio", feeType: "Hourly", amount: "150" },
    { phase: "Design", consultant: "Engineer", feeType: "Fixed", amount: null },
    { phase: "Site visits", consultant: "Studio", feeType: "Hourly", amount: null },
    { phase: "No fees", consultant: "", feeType: "", amount: null },
  ]);
  assert.deepEqual(grid[2], ["Design", "$100.25\n$150/hour", "Incomplete", "Not specified"]);
  assert.deepEqual(grid[3], ["Site visits", "Hourly (rate not specified)", "—", "Not specified"]);
  assert.equal(grid.at(-1)![1], "Incomplete\n+ hourly fees");
  assert.equal(grid.at(-1)![0], "Fixed Fee Subtotal");
  assert.equal(grid.at(-2)!.at(-1), "Not specified", "no arithmetic-based overall duration");
  assert.equal(grid[4][0], "No fees");
});

test("same-name phases retain identity, cents, zero and credits in the schedule", () => {
  const grid = buildScheduleTable([
    { phaseId: "a", phase: "Review", consultant: "Studio", feeType: "Fixed", amount: "0.10" },
    { phaseId: "a", phase: "Review", consultant: "Studio", feeType: "Fixed", amount: "0.20" },
    { phaseId: "b", phase: "Review", consultant: "Studio", feeType: "Fixed", amount: "-0.30" },
    { phaseId: "c", phase: "Other", consultant: "", feeType: "Fixed", amount: "0" },
  ]);
  assert.equal(grid.length, 7);
  assert.equal(grid[2][1], "$0.30");
  assert.equal(grid[3][1], "-$0.30");
  assert.equal(grid.at(-1)![1], "$0");
  assert(grid[1].includes("Unassigned consultant"));
});

test("schedule table aliases render consultant columns, retain evidence and never use personal scope", async () => {
  for (const [tag, count] of [["schedule_table", 2], ["proposal_schedule_table", 1]] as const) {
    const requests: any[] = [];
    let dimensions = { rows: 0, columns: 0 };
    const merges: any[] = [];
    const docs = { documents: {
      batchUpdate: async ({ requestBody }: any) => {
        requests.push(...requestBody.requests);
        for (const request of requestBody.requests) if (request.insertTable) dimensions = request.insertTable;
        for (const request of requestBody.requests) if (request.mergeTableCells) merges.push(request.mergeTableCells.tableRange);
        return { data: {} };
      },
      get: async () => ({ data: { body: { content: [
        { paragraph: { elements: [{ startIndex: 1, textRun: { content: `{{${tag}}}` } }] } },
        { startIndex: 2, table: { tableRows: Array.from({ length: dimensions.rows }, (_, row) => ({
          tableCells: Array.from({ length: dimensions.columns }, (_, col) => {
            const covering = merges.find(range => {
              const head = range.tableCellLocation;
              return row >= head.rowIndex && row < head.rowIndex + range.rowSpan &&
                col >= head.columnIndex && col < head.columnIndex + range.columnSpan;
            });
            if (covering && (row !== covering.tableCellLocation.rowIndex || col !== covering.tableCellLocation.columnIndex)) return [];
            return [{
              tableCellStyle: { rowSpan: covering?.rowSpan || 1, columnSpan: covering?.columnSpan || 1 },
              content: [{ startIndex: 100 + row * 100 + col * 3 }],
            }];
          }).flat(),
        })) } },
      ] } } }),
    } } as unknown as docs_v1.Docs;
    const drive = { files: { copy: async () => ({ data: { id: "schedule-copy" } }) } } as unknown as drive_v3.Drive;
    const rows = [{ phaseId: "a", phase: "Planning", timeline: "2 weeks", consultant: "Studio", feeType: "Fixed", amount: "900" },
      ...(count === 2 ? [{ phaseId: "a", phase: "Planning", timeline: "2 weeks", consultant: "Engineer", feeType: "Fixed", amount: "200" }] : [])];
    const result = await generateDocument("sample", { templateId: "original", templateName: "Example", outputName: "Example", sectionOrder: [],
      tagMappings: [{ tagName: tag, tagType: "field", fieldValueId: `${PROPOSAL_SOURCE_FIELD_PREFIX}${tag}`, customContent: null, snippetId: null }],
    }, docs, drive, { [tag]: "", _proposal_phases_json: JSON.stringify(rows), project_general_timeline: "9 weeks total" });
    assert.deepEqual({ rows: dimensions.rows, columns: dimensions.columns }, { rows: 5, columns: count + 2 });
    assert.equal(merges.length, count === 2 ? 5 : 3);
    assert(requests.some(request => request.insertText?.text === "Lump Sum Fee"));
    assert(requests.some(request => request.insertText?.text === "9 weeks total"));
    assert(requests.some(request => request.insertText?.text === "$900"));
    assert.deepEqual(requests.flatMap(request => request.insertText ? [request.insertText.text] : []).sort(),
      buildScheduleTable(rows, "9 weeks total").flat().filter(Boolean).sort(), "populate only the correct merged head cells");
    assert.deepEqual(result.inputs.phases, rows);
    assert.equal(result.inputs.fields.project_general_timeline, "9 weeks total");
    assert(!requests.some(request => request.replaceAllText?.containsText.text === `{{${tag}}}`));
  }
});

test("schedule table populates merged head cells accurately when Google Docs keeps merged-away cells in tableCells and shifts table startIndex", async () => {
  const requests: any[] = [];
  let dimensions = { rows: 0, columns: 0 };
  const merges: any[] = [];
  const actualTableStart = 15; // Not tagLocation.startIndex + 1 (which would be 11)
  const docs = { documents: {
    batchUpdate: async ({ requestBody }: any) => {
      requests.push(...requestBody.requests);
      for (const request of requestBody.requests) if (request.insertTable) dimensions = request.insertTable;
      for (const request of requestBody.requests) if (request.mergeTableCells) {
        assert.equal(request.mergeTableCells.tableRange.tableCellLocation.tableStartLocation.index, actualTableStart);
        merges.push(request.mergeTableCells.tableRange);
      }
      return { data: {} };
    },
    get: async () => ({ data: { body: { content: [
      { paragraph: { elements: [{ startIndex: 10, textRun: { content: "{{schedule_table}}" } }] } },
      ...(dimensions.rows > 0 ? [{ startIndex: actualTableStart, table: { tableRows: Array.from({ length: dimensions.rows }, (_, row) => ({
        // Real Google Docs API retains all columns in tableCells even after mergeTableCells,
        // with merged-away cells having empty content.
        tableCells: Array.from({ length: dimensions.columns }, (_, col) => {
          const covering = merges.find(range => {
            const head = range.tableCellLocation;
            return row >= head.rowIndex && row < head.rowIndex + range.rowSpan &&
              col >= head.columnIndex && col < head.columnIndex + range.columnSpan;
          });
          const isMergedAway = covering && (row !== covering.tableCellLocation.rowIndex || col !== covering.tableCellLocation.columnIndex);
          return {
            tableCellStyle: { rowSpan: isMergedAway ? 1 : (covering?.rowSpan || 1), columnSpan: isMergedAway ? 1 : (covering?.columnSpan || 1) },
            content: isMergedAway ? [] : [{ startIndex: 100 + row * 100 + col * 3, paragraph: { elements: [{ startIndex: 100 + row * 100 + col * 3, textRun: { content: "\n" } }] } }],
          };
        }),
      })) } }] : []),
    ] } } }),
  } } as unknown as docs_v1.Docs;
  const drive = { files: { copy: async () => ({ data: { id: "schedule-copy-real" } }) } } as unknown as drive_v3.Drive;
  const rows = [
    { phaseId: "a", phase: "Schematic Design", timeline: "5 weeks", consultant: "Interior Design", feeType: "Fixed", amount: "5000" },
    { phaseId: "b", phase: "Design Development", timeline: "6 wks", consultant: "Interior Design", feeType: "Fixed", amount: "4378" },
    { phaseId: "b", phase: "Design Development", timeline: "6 wks", consultant: "Architecture", feeType: "Fixed", amount: "1234" },
  ];
  await generateDocument("sample", { templateId: "original", templateName: "Example", outputName: "Example", sectionOrder: [],
    tagMappings: [{ tagName: "schedule_table", tagType: "field", fieldValueId: `${PROPOSAL_SOURCE_FIELD_PREFIX}schedule_table`, customContent: null, snippetId: null }],
  }, docs, drive, { schedule_table: "", _proposal_phases_json: JSON.stringify(rows), project_general_timeline: "9 months" });
  const insertedTexts = requests.flatMap(request => request.insertText ? [request.insertText.text] : []).sort();
  assert.deepEqual(insertedTexts, buildScheduleTable(rows, "9 months").flat().filter(Boolean).sort());
});

test("schedule formatting matches grouped headers and merged footer without highlights", () => {
  for (const consultants of [1, 2, 4]) {
    const columns = consultants + 2;
    const requests = scheduleStructureRequests(42, 9, columns, 468);
    const ranges = requests.flatMap(request => request.mergeTableCells ? [request.mergeTableCells.tableRange!] : []);
    assert(ranges.some(range => range.tableCellLocation!.rowIndex === 0 && range.rowSpan === 2 && range.tableCellLocation!.columnIndex === 0));
    assert(ranges.some(range => range.tableCellLocation!.rowIndex === 7 && range.rowSpan === 2 && range.tableCellLocation!.columnIndex === columns - 1));
    if (consultants > 1) {
      assert(ranges.some(range => range.tableCellLocation!.rowIndex === 0 && range.columnSpan === consultants));
      assert(ranges.some(range => range.tableCellLocation!.rowIndex === 8 && range.columnSpan === consultants));
    }
    const widths = requests.flatMap(request => request.updateTableColumnProperties ? [request.updateTableColumnProperties.tableColumnProperties!.width!.magnitude!] : []);
    assert(Math.abs(widths.reduce((sum, width) => sum + width, 0) - 468) < 0.001);
    const cellStyle = requests.find(request => request.updateTableCellStyle)?.updateTableCellStyle?.tableCellStyle;
    assert.equal(cellStyle?.contentAlignment, "MIDDLE");
    const rowStyles = requests.flatMap(request => request.updateTableRowStyle ? [request.updateTableRowStyle] : []);
    assert(rowStyles.some(style => !style.rowIndices && style.tableRowStyle?.preventOverflow === true));
    assert(rowStyles.some(style => JSON.stringify(style.rowIndices) === "[0,1]" && style.tableRowStyle?.tableHeader === true));
  }
  const styles = scheduleTextRequests([
    { index: 20, row: 0, column: 0, text: "Process Phase" },
    { index: 30, row: 2, column: 1, text: "$900" },
    { index: 40, row: 8, column: 1, text: "$31,250" },
  ], 9);
  const text = styles.flatMap(request => request.updateTextStyle ? [request.updateTextStyle] : []);
  assert.deepEqual(text.map(style => style.textStyle!.bold), [true, false, true]);
  assert.equal(text[1].range!.startIndex, 43, "later styling accounts for earlier inserted text");
  assert(text.every(style => style.fields!.includes("backgroundColor") && !style.textStyle!.backgroundColor), "reset any inherited highlight");
  const paragraphs = styles.flatMap(request => request.updateParagraphStyle ? [request.updateParagraphStyle] : []);
  assert(paragraphs.every(style => style.paragraphStyle?.keepLinesTogether === true));
  assert.deepEqual(paragraphs.map(style => style.paragraphStyle?.keepWithNext), [true, true, false]);
});

test("schedule requires Standard source before copy, while custom same-name fields remain ordinary", async () => {
  let copies = 0;
  const requests: any[] = [];
  const docs = { documents: { batchUpdate: async ({ requestBody }: any) => {
    requests.push(...requestBody.requests); return { data: {} };
  } } } as unknown as docs_v1.Docs;
  const drive = { files: { copy: async () => { copies++; return { data: { id: "copy" } }; } } } as unknown as drive_v3.Drive;
  const request = { templateId: "original", templateName: "Example", outputName: "Example", sectionOrder: [],
    tagMappings: [{ tagName: "schedule_table", tagType: "field" as const, fieldValueId: `${PROPOSAL_SOURCE_FIELD_PREFIX}schedule_table`, customContent: null, snippetId: null }],
  };
  await assert.rejects(() => generateDocument("sample", request, docs, drive, { schedule_table: "" }), /prepared Standard proposal/);
  assert.equal(copies, 0);
  await generateDocument("sample", { ...request, tagMappings: [{ ...request.tagMappings[0], fieldValueId: null, customContent: "My custom schedule" }] }, docs, drive, {});
  assert.equal(copies, 1);
  assert(requests.some(request => request.replaceAllText?.replaceText === "My custom schedule"));
  assert(!requests.some(request => request.insertTable));
});

test("compact scalar fields resolve in template and reusable content; user overrides and blank values survive", async () => {
  const originalRead = storage.getContentSnippetById;
  const requests: any[] = [];
  storage.getContentSnippetById = async () => ({ content: "Timeline: {{ph_ca_time}}. Mobile: {{ch_mobile}}." } as any);
  const originalIncrement = storage.incrementSnippetUsage;
  storage.incrementSnippetUsage = async () => {};
  try {
    const docs = { documents: { batchUpdate: async ({ requestBody }: any) => { requests.push(...requestBody.requests); return { data: {} }; } } } as unknown as docs_v1.Docs;
    const drive = { files: { copy: async () => ({ data: { id: "compact-copy" } }) } } as unknown as drive_v3.Drive;
    await generateDocument("sample", {
      templateId: "original", templateName: "Example", outputName: "Example", sectionOrder: [],
      tagMappings: [
        { tagName: "intro", tagType: "content", snippetId: "owned-content", fieldValueId: null, customContent: null },
        { tagName: "prop_created", tagType: "field", snippetId: null, fieldValueId: `${PROPOSAL_SOURCE_FIELD_PREFIX}prop_created`, customContent: null },
        { tagName: "proj_name", tagType: "field", snippetId: null, fieldValueId: null, customContent: "Deliberate override" },
      ],
    }, docs, drive, withBuiltinAliases({
      phase_construction_administration_timeline: "6 weeks", company_contract_holder_contact_mobile_phone: "",
      proposal_created_date: "07.29.2026", project_name: "Source project",
    }));
    const replacements = requests.filter(request => request.replaceAllText).map(request => request.replaceAllText);
    assert(replacements.some(request => request.containsText.text === "{{prop_created}}" && request.replaceText === "07.29.2026"));
    assert(replacements.some(request => request.containsText.text === "{{proj_name}}" && request.replaceText === "Deliberate override"));
    assert(replacements.some(request => request.containsText.text === "<<intro>>" && request.replaceText === "Timeline: 6 weeks. Mobile: ."));
  } finally {
    storage.getContentSnippetById = originalRead;
    storage.incrementSnippetUsage = originalIncrement;
  }
});

test("a personal field using a compact table name is still plain user content", async () => {
  const requests: any[] = [];
  const docs = { documents: { batchUpdate: async ({ requestBody }: any) => { requests.push(...requestBody.requests); return { data: {} }; } } } as unknown as docs_v1.Docs;
  const drive = { files: { copy: async () => ({ data: { id: "custom-copy" } }) } } as unknown as drive_v3.Drive;
  await generateDocument("sample", { templateId: "original", templateName: "Example", outputName: "Example", sectionOrder: [],
    tagMappings: [{ tagName: "fees_table", tagType: "field", fieldValueId: null, customContent: "My own field", snippetId: null }],
  }, docs, drive, {});
  assert(requests.some(request => request.replaceAllText?.replaceText === "My own field"));
  assert(!requests.some(request => request.insertTable));
});

test("computed bank aliases resolve owned canonical fields and reject unavailable IDs before copying", async () => {
  const originalRead = storage.getFieldValueById;
  let copies = 0;
  const requests: any[] = [];
  storage.getFieldValueById = async (userId, id) => userId === "sample" && id === "owned"
    ? ({ id, name: "firm_contact_name", value: "Sample Person" } as any) : undefined;
  try {
    const docs = { documents: { batchUpdate: async ({ requestBody }: any) => { requests.push(...requestBody.requests); return { data: {} }; } } } as unknown as docs_v1.Docs;
    const drive = { files: { copy: async () => { copies++; return { data: { id: "alias-copy" } }; } } } as unknown as drive_v3.Drive;
    const request = { templateId: "original", templateName: "Example", outputName: "Example", sectionOrder: [],
      tagMappings: [{ tagName: "firm_contact", tagType: "field" as const, fieldValueId: "builtin-alias:owned", customContent: null, snippetId: null }],
    };
    await generateDocument("sample", request, docs, drive);
    assert(requests.some(request => request.replaceAllText?.replaceText === "Sample Person"));
    await assert.rejects(() => generateDocument("foreign-user", request, docs, drive), /no longer available/);
    assert.equal(copies, 1);
  } finally { storage.getFieldValueById = originalRead; }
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

test("parseTemplate finds logo and text tags inside headers, footers, and tables", async () => {
  const docs = { documents: { get: async () => ({ data: {
    title: "Header Logo Template",
    headers: {
      "kix.header1": {
        content: [
          { table: { tableRows: [{ tableCells: [
            { content: [{ paragraph: { elements: [{ textRun: { content: "{{firm_logo}}" } }] } }] },
            { content: [{ paragraph: { elements: [{ textRun: { content: "{{client_logo}}" } }] } }] },
          ] }] } },
        ],
      },
    },
    body: {
      content: [
        { paragraph: { elements: [{ textRun: { content: "Project: {{proj_name}}\n" } }] } },
      ],
    },
    footers: {
      "kix.footer1": {
        content: [
          { paragraph: { elements: [{ textRun: { content: "{{firm_phone}}" } }] } },
        ],
      },
    },
  } }) } } as unknown as docs_v1.Docs;

  const parsed = await parseTemplate("tpl-header-logo", docs);
  assert.deepEqual(parsed.allTags.map(t => t.name), ["firm_logo", "client_logo", "proj_name", "firm_phone"]);
  assert.equal(parsed.sections[0].title, "Header");
  assert.equal(parsed.sections[parsed.sections.length - 1].title, "Footer");
});

test("generateDocument inserts inline logo images in headers/body, cleans up temp Drive files, and clears missing logos", async () => {
  const pngBuf = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(pngBuf, 0);
  pngBuf.writeUInt32BE(360, 16);
  pngBuf.writeUInt32BE(90, 20);
  const sampleLogo = `data:image/png;base64,${pngBuf.toString("base64")}`;

  const createdFiles: string[] = [];
  const grantedPerms: string[] = [];
  const deletedFiles: string[] = [];
  const batchRequests: any[] = [];

  const drive = {
    files: {
      copy: async () => ({ data: { id: "generated-logo-doc" } }),
      create: async ({ requestBody }: any) => {
        createdFiles.push(requestBody.mimeType);
        return { data: { id: "temp-logo-file-1", webContentLink: "https://drive.google.com/uc?export=download&id=temp-logo-file-1" } };
      },
      delete: async ({ fileId }: any) => {
        deletedFiles.push(fileId);
        return { data: {} };
      },
    },
    permissions: {
      create: async ({ fileId, requestBody }: any) => {
        grantedPerms.push(`${fileId}:${requestBody.type}:${requestBody.role}`);
        return { data: {} };
      },
    },
  } as unknown as drive_v3.Drive;

  const docs = {
    documents: {
      get: async () => ({
        data: {
          headers: {
            "kix.hdr": {
              content: [{
                paragraph: {
                  elements: [
                    { startIndex: 1, textRun: { content: "{{" } },
                    { startIndex: 3, textRun: { content: "firm_logo}}" } },
                  ],
                },
              }],
            },
          },
          body: {
            content: [{
              paragraph: {
                elements: [{ startIndex: 10, textRun: { content: "Client: {{client_logo}}\n" } }],
              },
            }],
          },
        },
      }),
      batchUpdate: async ({ requestBody }: any) => {
        batchRequests.push(...requestBody.requests);
        return { data: {} };
      },
    },
  } as unknown as docs_v1.Docs;

  const result = await generateDocument(
    "test-user",
    {
      templateId: "tpl-1",
      templateName: "Proposal Template",
      outputName: "Proposal With Logo",
      tagMappings: [
        { tagName: "firm_logo", tagType: "field", fieldValueId: "proposal-source:firm_logo" },
        { tagName: "client_logo", tagType: "field", fieldValueId: "proposal-source:client_logo" },
      ],
      sectionOrder: [],
    },
    docs,
    drive,
    { firm_logo: "Uploaded logo", client_logo: "" },
    undefined,
    { firm_logo: sampleLogo, client_logo: "" },
  );

  assert.equal(result.documentId, "generated-logo-doc");
  // Generation evidence keeps human-readable status, never raw base64.
  assert.equal((result.inputs?.fields as Record<string, string>).firm_logo, "Uploaded logo");
  // Missing client_logo is cleared via replaceAllText.
  assert.ok(batchRequests.some(r => r.replaceAllText?.containsText?.text === "{{client_logo}}" && r.replaceAllText?.replaceText === ""));
  // firm_logo is NOT replaced with text; it is deleted and replaced with an inline image in the header.
  assert.ok(!batchRequests.some(r => r.replaceAllText?.containsText?.text === "{{firm_logo}}"));
  const imageReq = batchRequests.find(r => r.insertInlineImage);
  assert.ok(imageReq);
  assert.equal(imageReq.insertInlineImage.location.segmentId, "kix.hdr");
  assert.equal(imageReq.insertInlineImage.location.index, 1);
  assert.equal(imageReq.insertInlineImage.objectSize.width.magnitude, 180);
  assert.equal(imageReq.insertInlineImage.objectSize.height.magnitude, 45);
  // Temp file was uploaded once, granted temporary read access, and deleted.
  assert.deepEqual(createdFiles, ["image/png"]);
  assert.deepEqual(grantedPerms, ["temp-logo-file-1:anyone:reader"]);
  assert.deepEqual(deletedFiles, ["temp-logo-file-1"]);
});
