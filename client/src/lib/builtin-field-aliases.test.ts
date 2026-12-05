import test from "node:test";
import assert from "node:assert/strict";
import type { FieldValue, TagMapping, TemplateTag } from "@shared/schema";
import { projectedBuiltinFieldValues, autoMapBuiltinAliases } from "./builtin-field-aliases";
import { mergeProposalValues, proposalSourceValues } from "./proposal-source-fields";

const row = (id: string, name: string, value: string) => ({ id, name, value, userId: "sample", createdAt: new Date(), updatedAt: new Date() }) as FieldValue;
test("personal aliases are computed, read-only bindings; user names/values and content mappings stay intact", () => {
  const fields = [row("one", "invoice_grand_total", "$400"), row("two", "firm_contact_name", "Sample Person"),
    row("custom", "inv_total", "User-owned total"), row("private-project", "project_name", "Previous project"),
    row("phase", "phase_arbitrary_timeline", "User-created")];
  const before = JSON.stringify(fields);
  const projected = projectedBuiltinFieldValues(fields);
  assert.equal(projected.find(field => field.name === "inv_total")?.id, "custom");
  assert.equal(projected.find(field => field.name === "firm_contact")?.id, "builtin-alias:two");
  assert(!projected.some(field => field.name === "proj_name" || field.name === "ph_arbitrary_time"));
  assert.equal(JSON.stringify(fields), before);
  const tags = [{ name: "firm_contact", tagType: "field" }, { name: "firm_contact", tagType: "content" }] as TemplateTag[];
  const mapped = autoMapBuiltinAliases(tags, new Map(), projected);
  assert.equal(mapped.size, 1);
  assert.equal(mapped.get("firm_contact:field")?.fieldValueId, "builtin-alias:two");
  const custom = new Map<string, TagMapping>([["firm_contact:field", { tagName: "firm_contact", tagType: "field", customContent: "Keep override", fieldValueId: null, snippetId: null }]]);
  assert.strictEqual(autoMapBuiltinAliases(tags, custom, projected), custom);
});

test("proposal merge keeps custom short fields while canonical source blanks stay authoritative", () => {
  const source = proposalSourceValues({ proposal_total: "", prop_total: "", project_name: "" });
  const personal = [row("custom", "prop_total", "My custom value"), row("old", "project_name", "Other project")];
  const merged = mergeProposalValues(source, personal);
  assert.equal(merged.find(field => field.name === "prop_total")?.id, "custom");
  assert.equal(merged.find(field => field.name === "project_name")?.value, "");
});
