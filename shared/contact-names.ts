type NameInput = { fullName?: string; firstName?: string | null; lastName?: string | null };

/** Name components are entered explicitly, never guessed from a legacy name. */
export function joinContactName(firstName?: string | null, lastName?: string | null): string {
  return [firstName?.trim(), lastName?.trim()].filter(Boolean).join(" ");
}

export function normalizeContactName<T extends NameInput>(input: T, existing?: NameInput): T & NameInput {
  const has = (key: keyof NameInput) => Object.hasOwn(input, key);
  if (has("firstName") || has("lastName")) {
    const firstName = (has("firstName") ? input.firstName : existing?.firstName)?.trim() || null;
    const lastName = (has("lastName") ? input.lastName : existing?.lastName)?.trim() || null;
    return { ...input, firstName, lastName,
      fullName: joinContactName(firstName, lastName) || input.fullName?.trim() || existing?.fullName || "" };
  }
  // Legacy callers can still rename a person with fullName. Previously entered
  // name components must not continue greeting a different person after that.
  if (input.fullName !== undefined && existing && input.fullName.trim() !== existing.fullName) {
    return { ...input, fullName: input.fullName.trim(), firstName: null, lastName: null };
  }
  return { ...input };
}
