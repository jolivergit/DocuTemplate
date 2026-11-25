import test from "node:test";
import assert from "node:assert/strict";
import type { TagMapping, TemplateTag } from "@shared/schema";
import { autoMapProposalFields, mergeProposalValues, proposalSourceValues } from "./proposal-source-fields";

const tags = ["project_name", "construction_administration_timeline", "unknown"].map(name => ({
  name, tagType: "field", type: "tag", startIndex: 0, endIndex: 5,
})) as TemplateTag[];

test("source rows hide internal JSON and blank source values shadow stale personal data without mutation", () => {
  const source = proposalSourceValues({ project_name: "", _proposal_phases_json: "[private]", construction_administration_timeline: "6 weeks" });
  const personal = [{ ...source[0], id: "personal", value: "Other project" }, { ...source[0], id: "other", name: "custom", value: "Keep me" }];
  const before = JSON.stringify(personal), merged = mergeProposalValues(source, personal);
  assert.equal(merged.find(field => field.name === "project_name")?.value, "");
  assert.equal(merged.find(field => field.name === "custom")?.value, "Keep me");
  assert(!merged.some(field => field.name.startsWith("_")));
  assert.equal(JSON.stringify(personal), before);
  assert.deepEqual(proposalSourceValues(null), []);
});
test("only referenced known fields are auto-mapped; source IDs keep live binding rather than freezing values", () => {
  const fields = { project_name: "Practice", construction_administration_timeline: "6 weeks", unused: "Unused" };
  const mapped = autoMapProposalFields(tags, new Map(), fields);
  assert.equal(mapped.size, 2);
  assert.equal(mapped.get("construction_administration_timeline:field")?.fieldValueId, "proposal-source:construction_administration_timeline");
  assert.equal(mapped.get("construction_administration_timeline:field")?.customContent, null);
  assert(!mapped.has("unused:field")); assert(!mapped.has("unknown:field"));
});
test("source refresh preserves deliberate custom, personal and source-to-source overrides", () => {
  for (const mapping of [
    { fieldValueId: null, customContent: "Custom label" },
    { fieldValueId: "personal-field", customContent: null },
    { fieldValueId: "proposal-source:company_client_name", customContent: null },
  ]) {
    const current = new Map<string, TagMapping>([["project_name:field", { tagName: "project_name", tagType: "field", snippetId: null, ...mapping }]]);
    const result = autoMapProposalFields(tags, current, { project_name: "Fresh source" });
    assert.strictEqual(result, current);
    assert.equal(result.get("project_name:field")?.fieldValueId, mapping.fieldValueId);
    assert.equal(result.get("project_name:field")?.customContent, mapping.customContent);
  }
});
