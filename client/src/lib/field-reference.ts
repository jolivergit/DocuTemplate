import type { FieldValue } from "@shared/schema";
import { BUILTIN_ALIAS_FIELD_PREFIX, BUILTIN_TAG_NAMES, canonicalTableTag, compactBuiltinTag } from "@shared/builtin-template-tags";
import { PROPOSAL_SOURCE_FIELD_PREFIX } from "@shared/proposal-template-fields";

export interface FieldReferenceRow {
  key: string;
  name: string;
  token: string;
  label: string;
  description: string;
  source: string;
  kind: "automatic" | "custom";
  status: "loaded" | "blank" | "reference";
  hint: string;
  aliases: string[];
  fieldValue?: FieldValue;
}
export type FieldReferenceFilter = "all" | "automatic" | "custom";
export const isAutomaticField = (field: FieldValue) =>
  field.id.startsWith(PROPOSAL_SOURCE_FIELD_PREFIX) || field.id.startsWith(BUILTIN_ALIAS_FIELD_PREFIX);
const title = (value: string) => value.replace(/_/g, " ").replace(/\b\w/g, char => char.toUpperCase());

// Finite reference examples use real supported names. Actual prepared fields
// supply custom roles, arbitrary phase counts and identity-specific names.
const catalogNames = new Set([
  ...Object.keys(BUILTIN_TAG_NAMES),
  ...["name", "phone", "email", "address", "city", "state", "zip", "logo"].map(suffix => `firm_${suffix}`),
  "client_company",
]);
for (const role of ["contract_holder", "client", "mep_engineering", "structural_engineering", "1"]) {
  for (const suffix of ["name", "role", "phone", "email", "website", "logo", "address", "address_line_1", "address_line_2", "city", "state", "zip",
    "contact_name", "contact_first_name", "contact_last_name", "contact_title", "contact_office_phone", "contact_mobile_phone", "contact_email"]) {
    catalogNames.add(`company_${role}_${suffix}`);
  }
}
for (const phase of ["1", "planning", "schematic_design", "design_development", "documentation", "furniture_specification", "permit_submission", "construction_administration"]) {
  for (const suffix of ["name", "timeline", "fixed_total", "fee_count", "consultants", "hourly_rates", "fees"])
    catalogNames.add(`phase_${phase}_${suffix}`);
}
for (const suffix of ["consultant", "type", "amount", "amount_raw"]) catalogNames.add(`phase_1_fee_1_${suffix}`);
for (const role of ["team_member", "project_admin", "project_manager"])
  for (const suffix of role === "team_member" ? ["name", "email", "roles"] : ["name", "email"]) catalogNames.add(`${role}_1_${suffix}`);
for (const suffix of ["description", "amount", "amount_raw"]) catalogNames.add(`additional_service_1_${suffix}`);

const details: Record<string, [string, string]> = {
  project_name: ["Project name", "The project's saved name."],
  project_description: ["Project description", "The project's saved description."],
  project_start_date: ["Anticipated start date", "The project's current anticipated design start date, formatted Month YYYY (e.g., April 2026). Not the project creation or proposal date; blank until set."],
  project_address: ["Project site address", "The complete job-site address, not the client's mailing address."],
  project_general_timeline: ["Project timeline", "The saved overall project duration; not a sum of phase durations."],
  project_timeline: ["Project timeline", "The saved overall project duration; not a sum of phase durations."],
  project_potential_fee: ["Potential project fee", "The opportunity's estimated fee, not the agreed proposal total."],
  project_estimated_reimbursable_expenses: ["Project reimbursable estimate", "The current project's estimated reimbursable expenses, separate from fixed fees and actual invoice expenses."],
  proposal_total: ["Proposal total", "Total fixed fees for a Standard proposal, or the Additional Services line-item total. Hourly rates are excluded."],
  proposal_fixed_total: ["Proposal fixed fees", "The selected Standard proposal's fixed fees, excluding hourly rates. Missing amounts leave the total blank."],
  proposal_estimated_reimbursable_expenses: ["Estimated reimbursable expenses", "The Standard proposal's expense estimate, separate from fixed fees. Drafts use the project estimate; issued proposals preserve their recorded amount."],
  proposal_date: ["Proposal date", "The sent date when set; otherwise today's preparation/generation date. Not the design start date."],
  proposal_created_date: ["Proposal created date", "The proposal record's creation date, not the Google file's creation date."],
  proposal_date_sent: ["Proposal sent date", "The actual sent date, blank until recorded."],
  proposal_date_signed: ["Proposal signed date", "The actual signed date, blank until recorded."],
  client_company: ["Client company", "The company in the project's unique Client role, which may differ from the Contract Holder."],
  firm_contact_name: ["Firm contact", "The personal document contact's full name."],
  firm_contact_title: ["Firm contact title", "The personal document contact's title."],
  firm_address: ["Firm street address", "The firm's street address lines, without city, state or ZIP."],
  firm_full_address: ["Firm mailing address", "The firm's complete mailing address."],
  firm_logo: ["Firm logo", "Inserts the firm's uploaded logo image into the generated document. Cleared cleanly when no logo is uploaded."],
};
const tableDetails: Record<string, [string, string, string]> = {
  proposal_schedule_table: ["Schedule and fees", "Selected phases, consultant columns, saved durations, and fixed-fee totals.", "Prepare a Standard proposal to generate this table."],
  proposal_phases_table: ["Phase and fee table", "Selected phase/consultant fee lines in the original fee-table layout.", "Prepare a Standard proposal to generate this table."],
  additional_services_table: ["Additional Services table", "Description and amount rows for the selected Additional Services proposal.", "Prepare an Additional Services proposal to generate this table."],
  consultant_phases_table: ["Consultant fee table", "The selected consultant's phase and fee lines.", "Generate a consultant contract from a signed proposal to use this table."],
};

function describe(canonical: string) {
  const table = canonicalTableTag(canonical);
  if (table) return { label: tableDetails[table][0], description: tableDetails[table][1], source: "Generated table", hint: tableDetails[table][2] };
  let label = title(canonical), description = `The saved ${canonical.replace(/_/g, " ")} value.`;
  let source = "From project", hint = "Prepare a proposal from a project to load this value.";
  if (canonical.startsWith("proposal_") || canonical.startsWith("additional_service")) {
    source = "From proposal"; hint = "Prepare the relevant proposal to load this value.";
  } else if (canonical.startsWith("firm_")) {
    source = "From firm"; hint = "Save your Firm/Contact settings or prepare a proposal to load this value.";
  } else if (canonical.startsWith("invoice_") || /^(fee_line|hours_entry|expense_entry)_/.test(canonical)) {
    source = "From invoice"; hint = "Prepare an invoice document to use this field.";
  } else if (canonical.startsWith("consultant_")) {
    source = "From proposal"; hint = "Generate a consultant contract from a signed proposal to use this field.";
  }
  const company = canonical.match(/^company_(.+?)_(contact_.+|address_line_[12]|name|role|phone|email|website|logo|address|city|state|zip)$/);
  if (company) {
    const role = /^\d+$/.test(company[1]) ? `Company entry ${company[1]}` : title(company[1]);
    const suffix = company[2];
    const suffixLabels: Record<string, string> = { name: "company", contact_name: "contact name", contact_first_name: "first name",
      contact_last_name: "last name", contact_office_phone: "office phone", contact_phone: "office phone", contact_mobile_phone: "mobile phone", phone: "main phone", logo: "logo" };
    label = `${role} ${suffixLabels[suffix] || suffix.replace(/_/g, " ")}`;
    description = suffix === "logo"
      ? `Inserts the uploaded logo image for the project's ${role} company. Cleared cleanly when no logo is uploaded.`
      : suffix.startsWith("contact_")
      ? `The selected ${role} contact's ${suffix.slice(8).replace(/_/g, " ")}. Structured first/last names are not guessed from a full name.`
      : `The ${suffix === "name" ? "company name" : suffix.replace(/_/g, " ")} saved on the project's ${role} entry.`;
    hint = /^\d+$/.test(company[1]) ? `Prepare a proposal containing company entry ${company[1]}.`
      : `Prepare a proposal with a unique ${role} role, or use the numbered company fields.`;
  }
  const phase = canonical.match(/^phase_(.+)_(fixed_total|fee_count|hourly_rates|consultants|timeline|fees|name|fee_\d+_(?:consultant|type|amount_raw|amount))$/);
  if (phase) {
    const phaseName = /^\d+$/.test(phase[1]) ? `Selected phase ${phase[1]}` : phase[1].startsWith("id_") ? "This project's identified phase" : title(phase[1]);
    const meanings: Record<string, string> = { timeline: "The exact saved duration; it is never calculated or guessed.",
      fixed_total: "Fixed fees for this phase, excluding hourly rates. Missing fixed amounts leave the total blank.",
      fee_count: "The number of fee lines in this phase.", consultants: "Consultant names included in this phase.",
      hourly_rates: "The hourly-rate summary, not a fixed-fee total.", fees: "The phase's fixed and hourly fee summary.",
      name: "The phase's saved name." };
    label = `${phaseName} — ${phase[2].replace(/_/g, " ")}`;
    description = meanings[phase[2]] || `Fee line ${phase[2].replace(/^fee_/, "").replace(/_/g, " ")} for this selected phase; hourly amounts are rates.`;
    hint = /^\d+$/.test(phase[1]) ? "Prepare a proposal containing this phase number. Numbers follow proposal order."
      : phase[1].startsWith("id_") ? "This identity-specific tag belongs to its original project."
      : `Prepare a proposal containing a uniquely named ${phaseName} phase.`;
  }
  if (details[canonical]) [label, description] = details[canonical];
  return { label, description, source, hint };
}

/** Display-only. Never creates saved fields or pretends a catalog row is mappable. */
export function buildFieldReference(values: FieldValue[]): FieldReferenceRow[] {
  const visible = values.filter(field => !field.name.startsWith("_"));
  const byName = new Map(visible.map(field => [field.name, field]));
  const canonicalByName = new Map<string, string>();
  for (const name of [...Array.from(catalogNames), ...visible.filter(isAutomaticField).map(field => field.name)]) {
    if (!canonicalByName.has(name)) canonicalByName.set(name, name);
    const alias = compactBuiltinTag(name);
    if (alias && alias !== name) canonicalByName.set(alias, name);
  }
  const displayValues = visible.filter(field => {
    const alias = compactBuiltinTag(field.name);
    const counterpart = alias ? byName.get(alias) : undefined;
    return !isAutomaticField(field) || !counterpart || !isAutomaticField(counterpart) || counterpart.value !== field.value;
  });
  const rows: FieldReferenceRow[] = displayValues.map(field => {
    const automatic = isAutomaticField(field);
    const meta = automatic ? describe(canonicalByName.get(field.name) || field.name) : {
      label: title(field.name), description: `A reusable saved value you maintain yourself.${canonicalByName.has(field.name) ? " This name also has an automatic meaning; your saved field remains custom." : ""}`,
      source: "Custom field", hint: "",
    };
    return { ...meta, key: field.id, name: field.name, token: `{{${field.name}}}`,
      kind: automatic ? "automatic" : "custom",
      status: automatic && canonicalTableTag(field.name) || field.value.trim() ? "loaded" : "blank", fieldValue: field,
      aliases: automatic && canonicalByName.get(field.name) !== field.name ? [canonicalByName.get(field.name) || field.name] : [],
    };
  });
  const names = new Set(rows.map(row => row.name));
  for (const canonical of Array.from(catalogNames)) {
    const preferred = compactBuiltinTag(canonical) || canonical;
    // A custom short-name collision stays custom; reference the long built-in instead.
    const name = byName.has(preferred) && !isAutomaticField(byName.get(preferred)!) ? canonical : preferred;
    if (names.has(name)) continue;
    names.add(name);
    rows.push({ ...describe(canonical), key: `reference:${name}`, name, token: `{{${name}}}`,
      kind: "automatic", status: "reference", aliases: name === canonical ? [] : [canonical] });
  }
  return rows;
}

export function filterFieldReference(rows: FieldReferenceRow[], search: string, kind: FieldReferenceFilter) {
  const query = search.trim().toLowerCase().replace(/[{}]/g, "");
  return rows.filter(row => (kind === "all" || row.kind === kind) &&
    [row.name, row.label, row.description, row.source, ...row.aliases, row.fieldValue?.value || ""]
      .some(text => text.toLowerCase().includes(query)));
}
