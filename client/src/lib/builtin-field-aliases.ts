import type { FieldValue, TagMapping, TemplateTag } from "@shared/schema";
import { BUILTIN_ALIAS_FIELD_PREFIX, builtinAliasBindings, isPersonalBuiltinAliasSource } from "@shared/builtin-template-tags";

/** Computed rows bind to their owned original record, not to new saved fields. */
export function projectedBuiltinFieldValues(fields: FieldValue[]): FieldValue[] {
  const originals = new Map(fields.map(field => [field.name, field]));
  const values = Object.fromEntries(fields.filter(field => isPersonalBuiltinAliasSource(field.name))
    .map(field => [field.name, field.value]));
  const aliases = Object.entries(builtinAliasBindings(values, fields.map(field => field.name)))
    .map(([alias, canonical]) => {
      const original = originals.get(canonical)!;
      return { ...original, id: `${BUILTIN_ALIAS_FIELD_PREFIX}${original.id}`, name: alias };
    });
  return [...fields, ...aliases];
}

export function autoMapBuiltinAliases(tags: TemplateTag[], current: Map<string, TagMapping>, fields: FieldValue[]): Map<string, TagMapping> {
  const aliases = new Map(fields.filter(field => field.id.startsWith(BUILTIN_ALIAS_FIELD_PREFIX)).map(field => [field.name, field]));
  const next = new Map(current);
  for (const tag of tags) {
    const row = tag.tagType === "field" ? aliases.get(tag.name) : undefined;
    const key = `${tag.name}:field`;
    if (row && !next.has(key)) next.set(key, {
      tagName: tag.name, tagType: "field", fieldValueId: row.id, snippetId: null, customContent: null,
    });
  }
  return next.size === current.size ? current : next;
}
