import type { FieldValue, TagMapping, TemplateTag } from "@shared/schema";
import { PROPOSAL_SOURCE_FIELD_PREFIX } from "@shared/proposal-template-fields";
import { canonicalTableTag, compactBuiltinTag } from "@shared/builtin-template-tags";

export function proposalSourceValues(fields: Record<string, string> | null, now = new Date()): FieldValue[] {
  return Object.entries(fields || {}).filter(([name]) => !name.startsWith("_")).map(([name, value]) => ({
    id: `${PROPOSAL_SOURCE_FIELD_PREFIX}${name}`, name,
    value: canonicalTableTag(name) === "proposal_schedule_table" ? "Generated schedule and consultant fee table" :
      canonicalTableTag(name) === "proposal_phases_table" ? "Generated phase and fee table" :
      canonicalTableTag(name) === "additional_services_table" ? "Generated Additional Services table" : value,
    userId: "", createdAt: now, updatedAt: now,
  }));
}

export function mergeProposalValues(source: FieldValue[], personal: FieldValue[]): FieldValue[] {
  const personalNames = new Set(personal.map(field => field.name));
  const aliases = new Set(source.map(field => compactBuiltinTag(field.name)).filter(Boolean));
  const safeSource = source.filter(field => !aliases.has(field.name) || !personalNames.has(field.name));
  const sourceNames = new Set(safeSource.map(field => field.name));
  return [...safeSource, ...personal.filter(field => !sourceNames.has(field.name))];
}

export function autoMapProposalFields(tags: TemplateTag[], current: Map<string, TagMapping>, fields: Record<string, string>): Map<string, TagMapping> {
  const next = new Map(current);
  for (const tag of tags) {
    if (tag.tagType !== "field" || tag.name.startsWith("_") || !Object.hasOwn(fields, tag.name)) continue;
    const key = `${tag.name}:field`;
    // Preserve deliberate source-to-source mappings as well as custom/personal
    // overrides. Source IDs already resolve fresh values without rebinding.
    if (next.has(key)) continue;
    next.set(key, { tagName: tag.name, tagType: "field", snippetId: null, customContent: null,
      fieldValueId: `${PROPOSAL_SOURCE_FIELD_PREFIX}${tag.name}` });
  }
  return next.size === current.size ? current : next;
}
