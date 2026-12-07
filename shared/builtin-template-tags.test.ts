import test from "node:test";
import assert from "node:assert/strict";
import { builtinAliasBindings, canonicalTableTag, compactBuiltinTag, isBuiltinLogoTag, withBuiltinAliases } from "./builtin-template-tags";

test("compact tag families preserve names, date semantics, phones and detailed invoice fields", () => {
  for (const [old, compact] of Object.entries({
    project_square_footage: "proj_area", proposal_created_date: "prop_created", proposal_date_sent: "prop_sent",
    company_contract_holder_name: "ch_company", company_contract_holder_contact_name: "ch_contact",
    company_contract_holder_phone: "ch_main", company_contract_holder_contact_office_phone: "ch_office",
    company_contract_holder_contact_mobile_phone: "ch_mobile", company_2_contact_last_name: "co_2_last",
    company_client_contact_email: "client_contact_email", company_custom_role_address_line_1: "co_custom_role_addr1",
    company_client_logo: "client_logo", company_contract_holder_logo: "ch_logo", company_1_logo: "co_1_logo",
    company_mep_engineering_logo: "mep_logo", company_custom_role_logo: "co_custom_role_logo",
    phase_construction_administration_timeline: "ph_ca_time", phase_2_fixed_total: "ph_2_fixed",
    phase_1_fee_2_amount_raw: "ph_1_f2_raw", phase_lighting_review_fee_1_consultant: "ph_lighting_review_f1_name",
    phase_id_12345678_abcd_name: "phx_12345678_name",
    project_manager_2_email: "pm_2_email", project_admin_count: "pa_count", team_member_3_roles: "team_3_roles",
    additional_service_2_description: "as_2_desc", invoice_grand_total: "inv_total",
    fee_line_2_pct_complete: "inv_f2_pct", hours_entry_1_amount: "inv_h1_amount",
    expense_entry_2_detail: "inv_e2_detail", consultant_total: "cons_total",
  })) assert.equal(compactBuiltinTag(old), compact, old);
  assert.equal(compactBuiltinTag("_proposal_phases_json"), undefined);
  assert.equal(compactBuiltinTag("my_custom_field"), undefined);
  assert.equal(compactBuiltinTag("company_constructor_name"), "co_constructor_company");
  assert.equal(compactBuiltinTag("phase_constructor_timeline"), "ph_constructor_time");
});

test("aliases do not mutate input, change blank values, or overwrite custom names", () => {
  const original = { proposal_created_date: "07.29.2026", company_contract_holder_contact_mobile_phone: "", prop_created: "My custom date" };
  const before = JSON.stringify(original);
  const result = withBuiltinAliases(original, ["ch_mobile"]);
  assert.equal(result.prop_created, "My custom date");
  assert(!Object.hasOwn(result, "ch_mobile"));
  assert.equal(result.company_contract_holder_contact_mobile_phone, "");
  assert.equal(JSON.stringify(original), before);
  assert.equal(withBuiltinAliases({ company_contract_holder_contact_mobile_phone: "" }).ch_mobile, "");
});

test("ambiguous role/phase aliases are omitted even when their values match", () => {
  const values = {
    company_mep_name: "Same", company_mep_engineering_name: "Same",
    phase_id_12345678_aaaa_timeline: "6 weeks", phase_id_12345678_bbbb_timeline: "6 weeks",
  };
  const result = withBuiltinAliases(values);
  assert(!Object.hasOwn(result, "mep_company"));
  assert(!Object.hasOwn(result, "phx_12345678_time"));
  assert.equal(result.company_mep_name, "Same");
});

test("known equivalent legacy spellings share short names without ambiguity", () => {
  const bindings = builtinAliasBindings({
    project_timeline: "9 months", project_general_timeline: "9 months",
    additional_services_count: "2", proposal_additional_service_count: "2",
    company_contract_holder_contact_phone: "202.555.0101",
    company_contract_holder_contact_office_phone: "202.555.0101",
  });
  assert(bindings.proj_time); assert(bindings.as_count); assert(bindings.ch_office);
  assert.equal(canonicalTableTag("fees_table"), "proposal_phases_table");
  assert.equal(canonicalTableTag("as_table"), "additional_services_table");
  assert.equal(canonicalTableTag("cons_table"), "consultant_phases_table");
  assert.equal(isBuiltinLogoTag("firm_logo"), true);
  assert.equal(isBuiltinLogoTag("client_logo"), true);
  assert.equal(isBuiltinLogoTag("ch_logo"), true);
  assert.equal(isBuiltinLogoTag("co_1_logo"), true);
  assert.equal(isBuiltinLogoTag("company_client_logo"), true);
  assert.equal(isBuiltinLogoTag("my_logo"), false);
});
