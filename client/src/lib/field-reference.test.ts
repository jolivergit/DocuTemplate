import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { FieldValue } from "@shared/schema";
import { PROPOSAL_SOURCE_FIELD_PREFIX } from "@shared/proposal-template-fields";
import { BUILTIN_ALIAS_FIELD_PREFIX } from "@shared/builtin-template-tags";
import { buildFieldReference, filterFieldReference } from "./field-reference";

const field = (name: string, value: string, id = `owned-${name}`): FieldValue => ({
  name, value, id, userId: "fixture", createdAt: new Date(0), updatedAt: new Date(0),
});
const source = (name: string, value: string) => field(name, value, `${PROPOSAL_SOURCE_FIELD_PREFIX}${name}`);

test("automatic references exist without template/context but have no mappable saved record", () => {
  const rows = buildFieldReference([]);
  for (const name of ["proj_name", "prop_total", "ch_first", "ph_ca_time", "schedule_table", "firm_name"]) {
    const row = rows.find(row => row.name === name)!;
    assert(row, name); assert.equal(row.status, "reference"); assert.equal(row.kind, "automatic");
    assert.equal(row.fieldValue, undefined); assert.equal(row.token, `{{${name}}}`);
    assert(row.hint.length > 0);
  }
  assert.match(rows.find(row => row.name === "prop_date")!.description, /Not the design start date/);
  assert.match(rows.find(row => row.name === "proj_address")!.description, /not the client's mailing address/);
  assert(!rows.some(row => row.name.includes("project_admin_1_roles")));
});

test("loaded values retain original record identity and get friendly canonical metadata", () => {
  const project = source("proj_name", "Test project");
  const first = source("ch_first", "Pat");
  const rows = buildFieldReference([source("project_name", "Test project"), project, first]);
  const projectRow = rows.find(row => row.name === "proj_name")!;
  assert.equal(projectRow.fieldValue, project);
  assert.equal(projectRow.label, "Project name"); assert.equal(projectRow.source, "From project");
  assert.equal(projectRow.status, "loaded"); assert(projectRow.aliases.includes("project_name"));
  assert(!rows.some(row => row.name === "project_name"), "equivalent loaded aliases do not duplicate the card");
  assert.equal(rows.find(row => row.name === "ch_first")!.label, "Contract Holder first name");
});

test("custom name collisions remain custom and long built-in references remain separate", () => {
  const custom = field("proj_name", "My reusable label");
  const rows = buildFieldReference([custom]);
  const row = rows.find(row => row.name === "proj_name")!;
  assert.equal(row.kind, "custom"); assert.equal(row.source, "Custom field"); assert.equal(row.fieldValue, custom);
  assert.match(row.description, /remains custom/);
  const original = rows.find(row => row.name === "project_name")!;
  assert.equal(original.kind, "automatic"); assert.equal(original.status, "reference"); assert(!original.fieldValue);
  const withSource = buildFieldReference([custom, source("project_name", "Real project")]);
  assert.equal(withSource.find(row => row.name === "project_name")!.fieldValue!.value, "Real project");
});

test("blank loaded values are not unavailable and generated table output is not a missing scalar", () => {
  const rows = buildFieldReference([source("ch_mobile", ""), source("schedule_table", ""), source("prop_phases", "0")]);
  assert.equal(rows.find(row => row.name === "ch_mobile")!.status, "blank");
  assert.equal(rows.find(row => row.name === "schedule_table")!.status, "loaded");
  assert.equal(rows.find(row => row.name === "schedule_table")!.source, "Generated table");
  assert.equal(rows.find(row => row.name === "prop_phases")!.status, "loaded");
});

test("reference recognizes dynamic prepared identities while excluding hidden transport fields", () => {
  const canonical = "phase_id_abc_123_timeline";
  const rows = buildFieldReference([
    source(canonical, "4 weeks"), source("phx_abc123_time", "4 weeks"), source("_proposal_phases_json", "private transport"),
    field("_internal", "not for display"), field("firm_contact", "Jane", `${BUILTIN_ALIAS_FIELD_PREFIX}original`),
  ]);
  assert(!rows.some(row => row.name.startsWith("_")));
  assert.match(rows.find(row => row.name === "phx_abc123_time")!.label, /identified phase/);
  assert.equal(rows.find(row => row.name === "firm_contact")!.source, "From firm");
});

test("search includes meaning, source, aliases, exact braces and actual values; filters stay distinct", () => {
  const rows = buildFieldReference([field("meeting_count", "Seven reviews"), source("ch_first", "Pat")]);
  assert(filterFieldReference(rows, "{{ch_first}}", "automatic").some(row => row.name === "ch_first"));
  assert(filterFieldReference(rows, "contract holder", "automatic").some(row => row.name === "ch_first"));
  assert(filterFieldReference(rows, "company_contract_holder_contact_first_name", "automatic").some(row => row.name === "ch_first"));
  assert.equal(filterFieldReference(rows, "seven reviews", "custom")[0].name, "meeting_count");
  assert.equal(filterFieldReference(rows, "seven reviews", "automatic").length, 0);
  assert(filterFieldReference(rows, "generated table", "all").some(row => row.name === "schedule_table"));
});
