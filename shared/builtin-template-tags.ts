/** Compact names are a read-time projection, never a rename of saved user data. */
export const BUILTIN_ALIAS_FIELD_PREFIX = "builtin-alias:";
export const BUILTIN_TABLE_TAGS: Readonly<Record<string, string>> = {
  proposal_phases_table: "fees_table",
  proposal_schedule_table: "schedule_table",
  additional_services_table: "as_table",
  consultant_phases_table: "cons_table",
};

export const BUILTIN_TAG_NAMES: Readonly<Record<string, string>> = {
  project_id: "proj_id", project_name: "proj_name", project_description: "proj_desc",
  project_status: "proj_status", project_square_footage: "proj_area",
  project_address: "proj_address", project_address_line_1: "proj_addr1", project_address_line_2: "proj_addr2",
  project_city: "proj_city", project_state: "proj_state", project_zip: "proj_zip",
  project_timeline: "proj_time", project_general_timeline: "proj_time",
  project_probability: "proj_probability", project_potential_fee: "proj_fee",
  project_estimated_reimbursable_expenses: "proj_reimb",
  project_created_date: "proj_created", project_updated_date: "proj_updated",
  project_start_date: "proj_start",
  proposal_id: "prop_id", proposal_name: "prop_name", proposal_description: "prop_desc",
  proposal_type: "prop_type", proposal_status: "prop_status", proposal_date: "prop_date",
  proposal_date_sent: "prop_sent", proposal_date_signed: "prop_signed",
  proposal_created_date: "prop_created", proposal_updated_date: "prop_updated",
  proposal_total: "prop_total", proposal_fixed_total: "prop_fixed",
  proposal_estimated_reimbursable_expenses: "prop_reimb",
  proposal_phase_count: "prop_phases", proposal_phase_names: "prop_phase_names",
  proposal_additional_service_count: "as_count",
  firm_contact_name: "firm_contact", firm_contact_title: "firm_title",
  firm_address_line_1: "firm_addr1", firm_address_line_2: "firm_addr2",
  firm_full_address: "firm_full_addr",
  additional_services_count: "as_count", additional_services_total: "as_total",
  company_count: "co_count", company_names: "co_names",
  team_member_count: "team_count",
  project_admin_count: "pa_count", project_admin_names: "pa_names",
  project_manager_count: "pm_count", project_manager_names: "pm_names",
  invoice_number: "inv_number", invoice_date: "inv_date", invoice_status: "inv_status",
  invoice_fee_total: "inv_fees", invoice_additional_services_total: "inv_as",
  invoice_hours_total: "inv_hours", invoice_expense_total: "inv_expenses",
  invoice_grand_total: "inv_total",
  consultant_name: "cons_name", consultant_total: "cons_total",
  ...BUILTIN_TABLE_TAGS,
};

const companySuffixes: Readonly<Record<string, string>> = {
  contact_address_line_1: "contact_addr1", contact_address_line_2: "contact_addr2",
  contact_first_name: "first", contact_last_name: "last",
  contact_office_phone: "office", contact_mobile_phone: "mobile",
  contact_address: "contact_addr", contact_title: "title", contact_name: "contact",
  contact_phone: "office", contact_email: "contact_email",
  contact_city: "contact_city", contact_state: "contact_state", contact_zip: "contact_zip",
  address_line_1: "addr1", address_line_2: "addr2", address: "address",
  name: "company", role: "role", phone: "main", email: "email", website: "website", logo: "logo",
  city: "city", state: "state", zip: "zip",
};
const companyCodes: Readonly<Record<string, string>> = {
  contract_holder: "ch", client: "client", mep: "mep", mep_engineering: "mep",
  structural: "struct", structural_engineering: "struct",
  equipment_vendor: "equip", furniture_vendor: "furn",
};
/** Explicit standard spellings, not initials guessed from arbitrary user names. */
const phaseCodes: Readonly<Record<string, string>> = {
  schematic_design: "sd", design_development: "dd", documentation: "docs",
  bid_permit: "bp", construction_administration: "ca", furniture_ff_e: "ffe",
};
const phaseSuffixes: Readonly<Record<string, string>> = {
  name: "name", timeline: "time", fixed_total: "fixed", fee_count: "fees",
  consultants: "consultants", hourly_rates: "rates", fees: "fee_text",
};

function splitSuffix(name: string, prefix: string, suffixes: Readonly<Record<string, string>>) {
  if (!name.startsWith(prefix)) return undefined;
  for (const suffix of Object.keys(suffixes).sort((a, b) => b.length - a.length)) {
    if (name.endsWith(`_${suffix}`)) {
      const context = name.slice(prefix.length, -suffix.length - 1);
      if (context) return { context, suffix: suffixes[suffix] };
    }
  }
  return undefined;
}

export function compactBuiltinTag(name: string): string | undefined {
  if (name.startsWith("_")) return undefined;
  if (Object.hasOwn(BUILTIN_TAG_NAMES, name)) return BUILTIN_TAG_NAMES[name];
  const company = splitSuffix(name, "company_", companySuffixes);
  if (company) return `${Object.hasOwn(companyCodes, company.context) ? companyCodes[company.context] : `co_${company.context}`}_${company.suffix}`;
  const phase = splitSuffix(name, "phase_", phaseSuffixes);
  const fee = name.match(/^phase_(.+)_fee_(\d+)_(consultant|type|amount|amount_raw)$/);
  const context = fee?.[1] || phase?.context;
  if (context) {
    const prefix = context.startsWith("id_")
      ? `phx_${context.slice(3).replace(/_/g, "").slice(0, 8)}`
      : `ph_${Object.hasOwn(phaseCodes, context) ? phaseCodes[context] : context}`;
    if (fee) return `${prefix}_f${fee[2]}_${fee[3] === "consultant" ? "name" : fee[3] === "amount_raw" ? "raw" : fee[3]}`;
    return `${prefix}_${phase!.suffix}`;
  }
  const member = name.match(/^(team_member|project_admin|project_manager)_(\d+)_(name|email|roles)$/);
  if (member) return `${{ team_member: "team", project_admin: "pa", project_manager: "pm" }[member[1]]}_${member[2]}_${member[3]}`;
  const item = name.match(/^additional_service_(\d+)_(description|amount|amount_raw)$/);
  if (item) return `as_${item[1]}_${item[2] === "description" ? "desc" : item[2] === "amount_raw" ? "raw" : "amount"}`;
  const invoiceLine = name.match(/^(fee_line|hours_entry|expense_entry)_(\d+)_(consultant|type|base_fee|pct_complete|hours|rate|earned|prev_billed|current|date|description|detail|amount)$/);
  if (invoiceLine) {
    const prefix = { fee_line: "inv_f", hours_entry: "inv_h", expense_entry: "inv_e" }[invoiceLine[1]];
    const suffix = ({ consultant: "name", base_fee: "base", pct_complete: "pct", prev_billed: "prev", description: "desc" } as Record<string, string>)[invoiceLine[3]] || invoiceLine[3];
    return `${prefix}${invoiceLine[2]}_${suffix}`;
  }
  return undefined;
}

// These pre-existing synonymous fields intentionally share a compact name.
const equivalentSources: Readonly<Record<string, string>> = {
  project_general_timeline: "project_timeline",
  proposal_additional_service_count: "additional_services_count",
};
function equivalent(name: string): string {
  return equivalentSources[name] || name.replace(/_contact_phone$/, "_contact_office_phone");
}

/** Omit ambiguous aliases even when their current values happen to be equal. */
export function builtinAliasBindings(fields: Readonly<Record<string, string>>, protectedNames: Iterable<string> = []): Record<string, string> {
  const blocked = new Set(protectedNames);
  const result: Record<string, string> = Object.create(null);
  const ambiguous = new Set<string>();
  for (const source of Object.keys(fields)) {
    const alias = compactBuiltinTag(source);
    if (!alias || alias === source || Object.hasOwn(fields, alias) || blocked.has(alias) || ambiguous.has(alias)) continue;
    if (result[alias] && equivalent(result[alias]) !== equivalent(source)) {
      delete result[alias];
      ambiguous.add(alias);
    } else {
      result[alias] = source;
    }
  }
  return result;
}

export function withBuiltinAliases(fields: Readonly<Record<string, string>>, protectedNames: Iterable<string> = []): Record<string, string> {
  const result = { ...fields };
  for (const [alias, source] of Object.entries(builtinAliasBindings(fields, protectedNames))) result[alias] = fields[source];
  return result;
}

export function canonicalTableTag(name: string): string | undefined {
  return Object.keys(BUILTIN_TABLE_TAGS).find(canonical => name === canonical || name === BUILTIN_TABLE_TAGS[canonical]);
}

export function isBuiltinLogoTag(name: string): boolean {
  if (name === "firm_logo") return true;
  if (name.startsWith("company_") && name.endsWith("_logo") && name.length > "company__logo".length) return true;
  if (name.endsWith("_logo")) {
    const prefix = name.slice(0, -"_logo".length);
    if (prefix.startsWith("co_") && prefix.length > 3) return true;
    if (Object.values(companyCodes).includes(prefix)) return true;
  }
  return false;
}

/** Only historical built-in bank values; project metadata needs project context. */
export function isPersonalBuiltinAliasSource(name: string): boolean {
  return !!compactBuiltinTag(name) && (
    name.startsWith("firm_") || name.startsWith("invoice_") ||
    /^(fee_line|hours_entry|expense_entry)_\d+_/.test(name)
  );
}
