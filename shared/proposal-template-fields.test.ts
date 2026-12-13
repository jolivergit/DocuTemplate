import test from "node:test";
import assert from "node:assert/strict";
import type { LeadWithCompanies, Profile, ProposalWithPhases } from "./schema";
import type { ProjectTeam } from "./project-setup";
import { buildProposalTemplateFields, templateSlug } from "./proposal-template-fields";
import { compactBuiltinTag } from "./builtin-template-tags";

const now = new Date("2026-11-24T12:00:00Z");
test("project start tags are explicit current project dates, not creation or proposal dates, and preserve custom ownership", () => {
  const f = fixture();
  let fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  assert.equal(fields.proj_start, ""); assert.equal(fields.project_start_date, "");
  f.project.anticipatedStartDate = "2026-07-29";
  fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  assert.equal(fields.proj_start, "July 2026"); assert.equal(fields.project_start_date, "July 2026");
  assert.notEqual(fields.proj_start, fields.proj_created);
  f.project.anticipatedStartDate = "2028-02-29";
  assert.equal(buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields.proj_start, "February 2028");
  const custom = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now, ["proj_start"]);
  assert(!Object.hasOwn(custom.fields, "proj_start")); assert(custom.aliasConflicts?.includes("proj_start"));
  assert.equal(custom.fields.project_start_date, "February 2028");
  f.project.anticipatedStartDate = null;
  assert.equal(buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields.proj_start, "");
});
test("reimbursable tags are separate estimates, preserve issued blanks, and protect custom aliases", () => {
  const f = fixture();
  const before = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  f.project.estimatedReimbursableExpenses = "900.25";
  f.proposal.estimatedReimbursableExpenses = "500.50";
  const result = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now);
  assert.equal(result.fields.prop_reimb, "$500.50"); assert.equal(result.fields.proj_reimb, "$900.25");
  assert.equal(result.fields.proposal_estimated_reimbursable_expenses, "$500.50");
  assert.equal(result.fields.prop_total, before.prop_total);
  assert.equal(result.fields.prop_fixed, before.prop_fixed);
  f.proposal.estimatedReimbursableExpenses = null;
  assert.equal(buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields.prop_reimb, "",
    "a legacy issued blank never falls back to the current project estimate");
  f.proposal.estimatedReimbursableExpenses = "0";
  assert.equal(buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields.prop_reimb, "$0");
  const custom = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now, ["prop_reimb"]);
  assert(!Object.hasOwn(custom.fields, "prop_reimb")); assert(custom.aliasConflicts?.includes("prop_reimb"));
  assert.equal(custom.fields.proposal_estimated_reimbursable_expenses, "$0");
  f.proposal.proposalType = "Additional Services";
  assert.equal(buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields.prop_reimb, "");
});
test("project-site tags use only the site's address and never borrow the client's mailing address", () => {
  const f = fixture();
  let fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  assert.equal(fields.client_address, "123 Example Street, Example City NY 10000");
  for (const tag of ["proj_address", "proj_addr1", "proj_addr2", "proj_city", "proj_state", "proj_zip"]) {
    assert.equal(fields[tag], "", tag);
  }
  Object.assign(f.project, { siteAddressLine1: "412 Jobsite St SE", siteAddressLine2: "Suite 200",
    siteCity: "Washington", siteState: "DC", siteZip: "20003" });
  fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  assert.equal(fields.proj_address, "412 Jobsite St SE, Suite 200, Washington, DC 20003");
  assert.equal(fields.proj_addr1, "412 Jobsite St SE");
  assert.equal(fields.proj_addr2, "Suite 200");
  assert.equal(fields.proj_city, "Washington");
  assert.equal(fields.proj_state, "DC");
  assert.equal(fields.proj_zip, "20003");
  assert.equal(fields.project_address, fields.proj_address);
  assert.equal(fields.project_address_line_1, fields.proj_addr1);
  assert.equal(fields.project_address_line_2, fields.proj_addr2);
  assert.equal(fields.client_address, "123 Example Street, Example City NY 10000");
  const conflicts = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now, ["proj_address"]);
  assert(!Object.hasOwn(conflicts.fields, "proj_address"));
  assert.equal(conflicts.fields.project_address, fields.project_address);
  assert(conflicts.aliasConflicts?.includes("proj_address"));
});
test("overlapping custom role suffixes cannot overwrite another company's selected contact", () => {
  const f = fixture();
  f.project.companies.push({
    ...f.project.companies[0], id: "c2", companyRole: "Client Contact", companyName: "Another company",
    linkedContact: { ...f.project.companies[0].linkedContact!, fullName: "Another person" },
  });
  const { fields } = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now);
  assert(!Object.hasOwn(fields, "company_client_contact_name"));
  assert(!Object.hasOwn(fields, "client_contact"));
  assert.equal(fields.co_1_contact, "Practice Contact");
  assert.equal(fields.co_2_company, "Another company");
  assert.equal(fields.co_2_contact, "Another person");
});
test("named role aliases never take precedence over numbered company identities", () => {
  const f = fixture();
  f.project.companies[0].companyRole = "2 Contact";
  f.project.companies.push({ ...f.project.companies[0], id: "c2", companyRole: "1 Contact",
    companyName: "Another company", linkedContact: { ...f.project.companies[0].linkedContact!, fullName: "Another person" } });
  const { fields } = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now);
  assert.equal(fields.co_1_contact, "Practice Contact");
  assert.equal(fields.co_2_contact, "Another person");
  assert.equal(fields.company_1_contact_name, "Practice Contact");
  assert.equal(fields.company_2_contact_name, "Another person");
});
test("every available compact source alias matches its legacy value without modifying records", () => {
  const f = fixture(), before = JSON.stringify(f);
  const { fields } = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now);
  for (const [name, value] of Object.entries(fields)) {
    const alias = compactBuiltinTag(name);
    if (alias && Object.hasOwn(fields, alias)) assert.equal(fields[alias], value, name);
  }
  assert.equal(fields.proj_name, f.project.projectName);
  assert.equal(fields.ph_ca_time, "6 weeks");
  assert.equal(fields.prop_total, "$1,200.25");
  assert.equal(fields.client_office, "555-0100");
  assert.equal(fields.prop_created, "11.24.2026");
  assert.equal(JSON.stringify(f), before);
});

test("personal short names are protected while original built-ins and stable phase aliases remain available", () => {
  const f = fixture();
  const prepared = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now,
    ["proj_name", "prop_created", "fees_table"]);
  for (const name of ["proj_name", "prop_created", "fees_table"]) {
    assert(!Object.hasOwn(prepared.fields, name));
    assert(prepared.aliasConflicts?.includes(name));
  }
  assert.equal(prepared.fields.project_name, f.project.projectName);
  assert.equal(prepared.fields.proposal_phases_table, "");
  const stable = Object.keys(prepared.fields).find(name => name.startsWith("phx_") && name.endsWith("_time"))!;
  assert(stable);
  f.proposal.phases[0].name = "Renamed phase";
  f.proposal.phases[0].feeLines[0].amount = null;
  const updated = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  assert.equal(updated[stable], "6 weeks");
  assert.equal(updated.prop_total, "");
  assert.equal(updated.ph_1_fixed, "");
  assert(!Object.hasOwn(updated, "ph_ca_time"));
});
const phase = (id = "phase-a", name = "Construction Administration") => ({
  id, projectPhaseId: `project-${id}`, name, timeline: "6 weeks", sortOrder: 0, feeLines: [
    { id: `fee-${id}`, consultant: "Architecture", feeType: "Fixed", amount: "1200.25", sortOrder: 0 },
    { id: `hour-${id}`, consultant: "Site visits", feeType: "Hourly", amount: "150", sortOrder: 1 },
  ],
});
function fixture() {
  const project = { id: 19, projectName: "Fictional renovation", description: "Project scope", status: "Active Project",
    squareFootage: "2500", generalTimeline: "9 months", potentialFee: "10000", probability: "HIGH",
    createdAt: now, updatedAt: now, companies: [
      { id: "c1", companyRole: "Client", companyName: "Project-specific client", addressLine1: "123 Example Street",
        addressLine2: null, city: "Example City", state: "NY", zip: "10000",
        linkedCompany: { name: "Address book client", email: "client@example.invalid", website: "https://example.invalid" },
        linkedContact: { fullName: "Practice Contact", title: "Director", email: "contact@example.invalid", phone: "555-0100" } },
    ] } as unknown as LeadWithCompanies;
  const proposal = { id: "doc-a", leadId: 19, name: "Practice proposal", description: "Proposal scope",
    proposalType: "Standard", status: "Draft", dateSent: null, dateSigned: null,
    createdAt: now, updatedAt: now, phases: [phase()], additionalLineItems: [] } as unknown as ProposalWithPhases;
  const team = { members: [
    { userId: "a", name: "Designer A", assigned: true, roles: ["Designer"] },
    { userId: "b", name: "Designer B", assigned: true, roles: ["Designer", "Project Admin"], email: "b@example.invalid" },
    { userId: "x", name: "Not assigned", assigned: false, roles: ["Project Manager"], email: "private@example.invalid" },
  ] } as ProjectTeam;
  const profile = { name: "Practice Studio", addressLine1: "9 Example Road", city: "Example City", contactName: "Studio Contact" } as Profile;
  return { project, proposal, team, profile };
}
test("loads client-facing project, proposal, firm, assigned team and linked company/contact fields", () => {
  const { proposal, project, profile, team } = fixture();
  const result = buildProposalTemplateFields(proposal, project, profile, team, now);
  assert.equal(result.proposalId, "doc-a"); assert.equal(result.projectId, 19);
  for (const [name, expected] of Object.entries({
    project_name: "Fictional renovation", project_general_timeline: "9 months", project_square_footage: "2500",
    proposal_description: "Proposal scope", proposal_date: "11.24.2026", firm_name: "Practice Studio",
    company_client_name: "Project-specific client", company_1_contact_name: "Practice Contact",
    company_client_contact_email: "contact@example.invalid", company_client_address: "123 Example Street, Example City NY 10000",
    designer_names: "Designer A, Designer B", designer_count: "2", project_admin_1_name: "Designer B",
    team_count: "2", team_member_1_email: "",
  })) assert.equal(result.fields[name], expected, name);
  assert(!JSON.stringify(result.fields).includes("private@example.invalid"));
});
test("template dates use padded MM.DD.YYYY while retaining their source dates, UTC boundaries and blanks", () => {
  const f = fixture();
  f.project.createdAt = new Date("2026-01-02T00:15:00Z");
  f.project.updatedAt = new Date("2026-07-29T12:00:00Z");
  f.proposal.createdAt = new Date("2026-07-29T00:05:00Z");
  f.proposal.updatedAt = new Date("2026-07-30T12:00:00Z");
  let fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, new Date("2026-08-03T12:00:00Z")).fields;
  assert.equal(fields.project_created_date, "01.02.2026");
  assert.equal(fields.project_updated_date, "07.29.2026");
  assert.equal(fields.proposal_created_date, "07.29.2026");
  assert.equal(fields.proposal_updated_date, "07.30.2026");
  assert.equal(fields.proposal_date, "08.03.2026", "unsent date uses preparation time, not record creation");
  assert.equal(fields.proposal_date_sent, "");
  assert.equal(fields.proposal_date_signed, "");
  f.proposal.dateSent = new Date("2026-12-31T23:30:00-05:00");
  f.proposal.dateSigned = new Date("2027-01-02T18:00:00Z");
  fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  assert.equal(fields.proposal_date_sent, "01.01.2027", "uses the existing UTC calendar-date convention");
  assert.equal(fields.proposal_date, "01.01.2027", "sent date remains authoritative once present");
  assert.equal(fields.proposal_date_signed, "01.02.2027");
  assert.equal(fields.proposal_created_date, "07.29.2026", "formatting does not change the source date");
});
test("contact name and phone components flow into role and indexed tags, preserving legacy aliases and blanks", () => {
  const f = fixture();
  const entry = f.project.companies[0];
  entry.companyRole = "ContractHolder";
  Object.assign(entry.linkedContact!, { fullName: "Mary Ann van den Berg", firstName: "Mary Ann", lastName: "van den Berg",
    phone: "202.207.3954", mobilePhone: "202.567.8908" });
  let fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  for (const prefix of ["company_contract_holder_", "company_1_"]) {
    assert.equal(fields[`${prefix}contact_name`], "Mary Ann van den Berg");
    assert.equal(fields[`${prefix}contact_first_name`], "Mary Ann");
    assert.equal(fields[`${prefix}contact_last_name`], "van den Berg");
    assert.equal(fields[`${prefix}contact_phone`], "202.207.3954");
    assert.equal(fields[`${prefix}contact_office_phone`], "202.207.3954");
    assert.equal(fields[`${prefix}contact_mobile_phone`], "202.567.8908");
  }
  Object.assign(entry.linkedContact!, { firstName: null, lastName: null, mobilePhone: null });
  fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  assert.equal(fields.company_contract_holder_contact_name, "Mary Ann van den Berg");
  assert.equal(fields.company_contract_holder_contact_first_name, "", "does not guess a legacy first name");
  assert.equal(fields.company_contract_holder_contact_mobile_phone, "");
});
test("uses the selected proposal scope, emits phase aliases and exact/range timelines without adding hourly rates", () => {
  const f = fixture(), before = JSON.stringify(f);
  const fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team, now).fields;
  assert.equal(fields.construction_administration_timeline, "6 weeks");
  assert.equal(fields.phase_construction_administration_timeline, "6 weeks");
  assert.equal(fields.phase_1_timeline, "6 weeks");
  assert.equal(fields.phase_id_project_phase_a_timeline, "6 weeks");
  assert.equal(fields.proposal_total, "$1,200.25");
  assert.equal(fields.phase_1_fixed_total, "$1,200.25");
  assert.equal(fields.phase_1_fee_2_amount, "$150");
  assert.equal(fields.phase_1_hourly_rates, "Site visits: $150/hour");
  assert.equal(JSON.parse(fields._proposal_phases_json)[0].timeline, "6 weeks");
  assert.equal(JSON.stringify(f), before, "does not mutate source scope");
  f.proposal.phases[0].timeline = "8–10 weeks";
  assert.equal(buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team).fields.construction_administration_timeline, "8–10 weeks");
});
test("duplicate normalized names omit ambiguous aliases; stable IDs survive a rename", () => {
  const f = fixture(); f.proposal.phases.push(phase("phase-b", "Construction-Administration") as any);
  let fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team).fields;
  assert(!Object.hasOwn(fields, "construction_administration_timeline"));
  assert(!Object.hasOwn(fields, "phase_construction_administration_timeline"));
  assert.equal(fields.phase_1_timeline, "6 weeks"); assert.equal(fields.phase_2_timeline, "6 weeks");
  f.proposal.phases[0].name = "Renamed phase";
  fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team).fields;
  assert.equal(fields.phase_id_project_phase_a_timeline, "6 weeks");
  assert.equal(fields.renamed_phase_timeline, "6 weeks");
  assert(!Object.hasOwn(fields, "phase_3_timeline"));
});
test("reserved/numeric phase and company names cannot overwrite indexed or project fields", () => {
  const f = fixture();
  f.proposal.phases = [phase("a", "1"), { ...phase("b", "Phase 1"), timeline: "10 weeks" }, phase("c", "Project") ] as any;
  f.project.companies.push({ ...f.project.companies[0], id: "c2", companyRole: "1", companyName: "Other company" });
  const fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team).fields;
  assert.equal(fields.phase_1_name, "1");
  assert.equal(fields.phase_1_timeline, "6 weeks");
  assert.equal(fields.project_timeline, "9 months");
  assert.equal(fields.company_1_name, "Project-specific client");
});
test("empty timelines stay empty and missing fixed amounts do not become a misleading partial total", () => {
  const f = fixture(); f.proposal.phases[0].timeline = null;
  f.proposal.phases[0].feeLines.push({ ...f.proposal.phases[0].feeLines[0], id: "missing", amount: null, sortOrder: 2 });
  const fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team).fields;
  assert.equal(fields.construction_administration_timeline, "");
  assert.equal(fields.proposal_total, ""); assert.equal(fields.phase_1_fixed_total, "");
  assert.equal(fields.phase_1_fee_3_amount, "");
  assert.equal(fields.proposal_date_signed, "");
});
test("Additional Services fields reuse their own record and never inherit Standard phase table data", () => {
  const f = fixture(); f.proposal.proposalType = "Additional Services";
  f.proposal.additionalLineItems = [{ id: "as1", sortOrder: 0, description: "Extra visits", amount: "500" }] as any;
  const fields = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team).fields;
  assert.equal(fields.additional_service_1_description, "Extra visits"); assert.equal(fields.additional_services_total, "$500");
  assert.equal(fields.proposal_total, "$500"); assert.equal(fields.proposal_phase_count, "0");
  assert(!Object.hasOwn(fields, "construction_administration_timeline"), "even legacy phase rows are not AS scope");
  assert(!Object.hasOwn(fields, "_proposal_phases_json")); assert(Object.hasOwn(fields, "additional_services_table"));
});
test("slug normalization is predictable for custom phases and company roles", () => {
  assert.equal(templateSlug("ContractHolder"), "contract_holder");
  assert.equal(templateSlug("Furniture (FF&E)"), "furniture_ff_e");
  assert.equal(templateSlug("  Café / Design  "), "cafe_design");
});
test("proposal_phase_names formats 1, 2, and 3+ phases as natural English lists", () => {
  const f = fixture();
  const one = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team).fields;
  assert.equal(one.proposal_phase_names, "Construction Administration");
  f.proposal.phases = [
    { ...f.proposal.phases[0], id: "p1", name: "Schematic Design", sortOrder: 0 },
    { ...f.proposal.phases[0], id: "p2", name: "Design Development", sortOrder: 1 },
  ];
  const two = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team).fields;
  assert.equal(two.proposal_phase_names, "Schematic Design and Design Development");
  assert.equal(two.prop_phase_names, "Schematic Design and Design Development");
  f.proposal.phases.push({ ...f.proposal.phases[0], id: "p3", name: "Construction Administration", sortOrder: 2 });
  const three = buildProposalTemplateFields(f.proposal, f.project, f.profile, f.team).fields;
  assert.equal(three.proposal_phase_names, "Schematic Design, Design Development, and Construction Administration");
});
