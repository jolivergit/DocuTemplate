import { formatReimbursableEstimate } from "./reimbursable-estimate";
import { formatProjectStartDate } from "./project-start-date";
import type { LeadWithCompanies, Profile, ProposalWithPhases } from "./schema";
import type { ProjectTeam } from "./project-setup";
import { builtinAliasBindings, withBuiltinAliases } from "./builtin-template-tags";
import { formatProjectSiteAddress } from "./project-site-address";
import { assembleProposalScope } from "./proposal-narrative";
import { LOGO_DISPLAY_LABEL } from "./logo";

export const PROPOSAL_SOURCE_FIELD_PREFIX = "proposal-source:";
export interface ProposalTemplateFields {
  proposalId: string;
  projectId: number;
  fields: Record<string, string>;
  aliasConflicts?: string[];
  scope?: { html: string; missingPhases: string[] };
}

/** Friendly aliases are omitted when normalization makes them ambiguous. */
export function templateSlug(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1_$2").normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}
const text = (value: unknown) => value == null ? "" : String(value);
const money = (value: string | number | null | undefined) => value == null || value === "" ? "" :
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Number(value));
const date = (value: Date | string | null | undefined) => value ? new Date(value)
  .toLocaleDateString("en-US", { timeZone: "UTC", month: "2-digit", day: "2-digit", year: "numeric" })
  .replace(/\//g, ".") : "";
const total = (amounts: (string | null)[]) => amounts.some(value => value == null || value.trim() === "" || !Number.isFinite(Number(value)))
  ? "" : money(amounts.reduce((sum, value) => sum + Number(value), 0));
const uniqueSlug = (values: string[], value: string) => {
  const slug = templateSlug(value);
  return slug && values.filter(other => templateSlug(other) === slug).length === 1 ? slug : null;
};

/** Only proposal-selected phase/fee snapshots supply scope, never all project phases. */
const formatList = (items: string[]): string => {
  const clean = items.filter(Boolean);
  if (clean.length <= 1) return clean[0] || "";
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(", ")}, and ${clean[clean.length - 1]}`;
};

export function buildProposalTemplateFields(
  proposal: ProposalWithPhases, project: LeadWithCompanies, profile: Profile | undefined,
  team: ProjectTeam, now = new Date(), protectedNames: string[] = [],
): ProposalTemplateFields {
  const fields: Record<string, string> = Object.create(null);
  const ambiguousFields = new Map<string, number>();
  const fieldPriorities = new Map<string, number>();
  const put = (prefix: string, values: Record<string, unknown>, priority = 2) => {
    for (const [key, value] of Object.entries(values)) {
      const name = `${prefix}${key}`;
      // A custom role such as "Client Contact" can otherwise overwrite Client's
      // contact_name even though the normalized role slugs themselves differ.
      if ((ambiguousFields.get(name) ?? -1) >= priority) continue;
      if ((fieldPriorities.get(name) ?? -1) > priority) continue;
      if ((fieldPriorities.get(name) ?? -1) < priority) {
        fields[name] = text(value);
        fieldPriorities.set(name, priority);
        ambiguousFields.delete(name);
        continue;
      }
      if (Object.hasOwn(fields, name)) {
        delete fields[name];
        ambiguousFields.set(name, priority);
      } else fields[name] = text(value);
    }
  };
  const address = (row: { addressLine1?: string | null; addressLine2?: string | null; city?: string | null; state?: string | null; zip?: string | null }) =>
    [row.addressLine1, row.addressLine2, [row.city, row.state, row.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");

  put("project_", {
    id: project.id, name: project.projectName, description: project.description, status: project.status,
    square_footage: project.squareFootage, general_timeline: project.generalTimeline, timeline: project.generalTimeline,
    address: formatProjectSiteAddress(project), address_line_1: project.siteAddressLine1, address_line_2: project.siteAddressLine2,
    city: project.siteCity, state: project.siteState, zip: project.siteZip,
    probability: project.probability, potential_fee: money(project.potentialFee),
    estimated_reimbursable_expenses: formatReimbursableEstimate(project.estimatedReimbursableExpenses),
    created_date: date(project.createdAt), updated_date: date(project.updatedAt),
    start_date: formatProjectStartDate(project.anticipatedStartDate),
  });
  put("firm_", {
    name: profile?.name, contact_name: profile?.contactName, contact_title: profile?.contactTitle,
    address: [profile?.addressLine1, profile?.addressLine2].filter(Boolean).join(", "),
    full_address: profile ? address(profile) : "", address_line_1: profile?.addressLine1,
    address_line_2: profile?.addressLine2, city: profile?.city, state: profile?.state, zip: profile?.zip,
    phone: profile?.phone, email: profile?.email, logo: profile?.logoDataUrl ? LOGO_DISPLAY_LABEL : "",
  });
  const phases = (proposal.proposalType === "Additional Services" ? [] : [...proposal.phases]).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id))
    .map(phase => ({ ...phase, feeLines: [...phase.feeLines].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id)) }));
  const additional = (proposal.proposalType === "Additional Services" ? [...(proposal.additionalLineItems || [])] : []).sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  const fixed = phases.flatMap(phase => phase.feeLines.filter(line => line.feeType === "Fixed").map(line => line.amount));
  const proposalTotal = total(proposal.proposalType === "Additional Services" ? additional.map(item => item.amount) : fixed);
  put("proposal_", {
    id: proposal.id, name: proposal.name, description: proposal.description, type: proposal.proposalType,
    status: proposal.status, date: date(proposal.dateSent || now), date_sent: date(proposal.dateSent),
    date_signed: date(proposal.dateSigned), created_date: date(proposal.createdAt), updated_date: date(proposal.updatedAt),
    total: proposalTotal, fixed_total: proposal.proposalType === "Standard" ? proposalTotal : "",
    estimated_reimbursable_expenses: proposal.proposalType === "Standard" ? formatReimbursableEstimate(proposal.estimatedReimbursableExpenses) : "",
    phase_count: phases.length, phase_names: formatList(phases.map(phase => phase.name)),
    additional_service_count: additional.length,
  });
  phases.forEach((phase, index) => {
    const lines = [...phase.feeLines].sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
    const values: Record<string, unknown> = {
      name: phase.name, timeline: phase.timeline, fixed_total: total(lines.filter(line => line.feeType === "Fixed").map(line => line.amount)),
      fee_count: lines.length, consultants: Array.from(new Set(lines.map(line => line.consultant))).join(", "),
      hourly_rates: lines.filter(line => line.feeType === "Hourly").map(line => `${line.consultant}: ${money(line.amount) || "Not specified"}/hour`).join("\n"),
      fees: lines.map(line => `${line.consultant}: ${money(line.amount) || "Not specified"}${line.feeType === "Hourly" ? "/hour" : " fixed"}`).join("\n"),
    };
    lines.forEach((line, feeIndex) => {
      const prefix = `fee_${feeIndex + 1}_`;
      Object.assign(values, { [`${prefix}consultant`]: line.consultant, [`${prefix}type`]: line.feeType,
        [`${prefix}amount`]: money(line.amount), [`${prefix}amount_raw`]: line.amount });
    });
    put(`phase_${index + 1}_`, values);
    put(`phase_id_${(phase.projectPhaseId || phase.id).replace(/-/g, "_")}_`, values);
    const slug = uniqueSlug(phases.map(row => row.name), phase.name);
    if (slug && !/^\d+$|^id_/.test(slug)) {
      put(`phase_${slug}_`, values, 1);
      // Retain the concise timeline spelling used in the user's existing content.
      const alias = `${slug}_timeline`;
      if (!/^(phase|project|proposal|firm|company|team|additional_service)_/.test(alias) && !Object.hasOwn(fields, alias)) fields[alias] = phase.timeline || "";
    }
  });
  put("additional_services_", { count: additional.length, total: proposal.proposalType === "Additional Services" ? proposalTotal : "" });
  additional.forEach((item, index) => put(`additional_service_${index + 1}_`, { description: item.description, amount: money(item.amount), amount_raw: item.amount }));
  const assigned = team.members.filter(member => member.assigned).sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
  put("team_", { count: assigned.length, names: assigned.map(member => member.name).join(", ") });
  assigned.forEach((member, index) => put(`team_member_${index + 1}_`, { name: member.name, email: member.email, roles: member.roles.join(", ") }));
  for (const role of ["Project Admin", "Project Manager", "Designer"] as const) {
    const members = assigned.filter(member => member.roles.includes(role));
    const prefix = `${templateSlug(role)}_`;
    put(prefix, { count: members.length, names: members.map(member => member.name).join(", ") });
    members.forEach((member, index) => put(`${prefix}${index + 1}_`, { name: member.name, email: member.email }));
  }
  const companies = [...project.companies].sort((a, b) => a.id.localeCompare(b.id));
  put("company_", { count: companies.length, names: companies.map(row => row.companyName || row.linkedCompany?.name || "").filter(Boolean).join(", ") });
  companies.forEach((entry, index) => {
    const linked = entry.linkedCompany;
    const location = {
      addressLine1: entry.addressLine1 ?? linked?.addressLine1, addressLine2: entry.addressLine2 ?? linked?.addressLine2,
      city: entry.city ?? linked?.city, state: entry.state ?? linked?.state, zip: entry.zip ?? linked?.zip,
    };
    const contact = entry.linkedContact;
    const values = {
      role: entry.companyRole, name: entry.companyName || linked?.name, address: address(location),
      address_line_1: location.addressLine1, address_line_2: location.addressLine2, city: location.city, state: location.state, zip: location.zip,
      phone: linked?.phone, email: linked?.email, website: linked?.website,
      logo: linked?.logoDataUrl ? LOGO_DISPLAY_LABEL : "",
      contact_name: contact?.fullName, contact_first_name: contact?.firstName, contact_last_name: contact?.lastName,
      contact_title: contact?.title, contact_phone: contact?.phone, contact_office_phone: contact?.phone,
      contact_mobile_phone: contact?.mobilePhone, contact_email: contact?.email,
      contact_address: contact ? address(contact) : "", contact_address_line_1: contact?.addressLine1,
      contact_address_line_2: contact?.addressLine2, contact_city: contact?.city, contact_state: contact?.state, contact_zip: contact?.zip,
    };
    put(`company_${index + 1}_`, values);
    const slug = uniqueSlug(companies.map(row => row.companyRole), entry.companyRole);
    if (slug && !/^\d+$/.test(slug)) put(`company_${slug}_`, values, 1);
  });
  if (proposal.proposalType === "Additional Services") {
    fields.additional_services_table = "";
    fields._additional_services_json = JSON.stringify(additional.map(item => ({ description: item.description, amount: item.amount })));
  } else {
    fields.proposal_phases_table = "";
    fields.proposal_schedule_table = "";
    fields._proposal_phases_json = JSON.stringify(phases.flatMap(phase => phase.feeLines.length
      ? phase.feeLines.map(line => ({ phaseId: phase.projectPhaseId || phase.id, phase: phase.name, timeline: phase.timeline, consultant: line.consultant, feeType: line.feeType, amount: line.amount }))
      : [{ phaseId: phase.projectPhaseId || phase.id, phase: phase.name, timeline: phase.timeline, consultant: "", feeType: "", amount: null }]));
  }
  const protectedSet = new Set(protectedNames);
  return { proposalId: proposal.id, projectId: project.id,
    scope: proposal.proposalType === "Standard" ? assembleProposalScope(phases) : undefined,
    fields: withBuiltinAliases(fields, protectedNames),
    aliasConflicts: Object.keys(builtinAliasBindings(fields)).filter(name => protectedSet.has(name)),
  };
}

/**
 * Resolves authorized logo data URLs using the same role-uniqueness and
 * compact-alias rules as buildProposalTemplateFields, without embedding raw
 * image bytes into the text field map or generation-input evidence.
 */
export function buildProposalLogoMap(
  project: LeadWithCompanies,
  profile: Profile | undefined,
  protectedNames: string[] = [],
): Record<string, string> {
  const raw: Record<string, string> = Object.create(null);
  raw.firm_logo = profile?.logoDataUrl || "";
  const companies = [...project.companies].sort((a, b) => a.id.localeCompare(b.id));
  companies.forEach((entry, index) => {
    const logo = entry.linkedCompany?.logoDataUrl || "";
    raw[`company_${index + 1}_logo`] = logo;
    const slug = uniqueSlug(companies.map(row => row.companyRole), entry.companyRole);
    if (slug && !/^\d+$/.test(slug)) raw[`company_${slug}_logo`] = logo;
  });
  return withBuiltinAliases(raw, protectedNames);
}
