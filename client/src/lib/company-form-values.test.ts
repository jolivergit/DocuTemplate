import test from "node:test";
import assert from "node:assert/strict";
import { companyFormDefaults, companyFormPayload, companyFormSchema } from "./company-form-values";

test("company editor keeps every saved detail and independent contact link in its payload", () => {
  const saved = {
    name: "Sample Studio", addressLine1: "10 Sample Street", addressLine2: "Suite 12",
    city: "Sample City", state: "NY", zip: "00123", phone: "(202) 555-0100",
    email: "studio@example.invalid", website: "https://example.invalid", logoDataUrl: null, notes: "Retain these notes",
  };
  // Only editable company fields are read by the defaults helper.
  const defaults = companyFormDefaults(saved as Parameters<typeof companyFormDefaults>[0]);
  assert.deepEqual(defaults, saved);
  const ids = ["contact-one", "contact-two", "contact-one"];
  const payload = companyFormPayload(companyFormSchema.parse(defaults), ids);
  assert.deepEqual(payload, { ...saved, contactIds: ["contact-one", "contact-two"] });
  assert.deepEqual(ids, ["contact-one", "contact-two", "contact-one"]);
  payload.contactIds.push("separate-copy");
  assert.equal(ids.includes("separate-copy"), false);
});

test("company editor clears only fields explicitly emptied, preserving all other details", () => {
  const values = {
    ...companyFormDefaults(), name: "Sample Studio", phone: "202.555.0100",
    addressLine1: "10 Sample Street", email: "studio@example.invalid", notes: "",
  };
  const payload = companyFormPayload(companyFormSchema.parse(values), []);
  assert.equal(payload.notes, null);
  assert.equal(payload.addressLine2, null);
  assert.equal(payload.phone, "202.555.0100");
  assert.equal(payload.email, "studio@example.invalid");
  assert.equal(payload.addressLine1, "10 Sample Street");
  assert.deepEqual(payload.contactIds, []);
});

test("company validation rejects blank names and invalid embedded email values", () => {
  assert.equal(companyFormSchema.safeParse({ ...companyFormDefaults(), name: "  " }).success, false);
  assert.equal(companyFormSchema.safeParse({ name: "Sample", email: "invalid" }).success, false);
  assert.equal(companyFormSchema.parse({ name: " Sample ", email: "" }).name, "Sample");
  assert.equal(companyFormSchema.safeParse({ name: "Sample", email: null }).success, true);
  assert.equal(companyFormSchema.safeParse({ name: "Sample", email: "studio@example.invalid" }).success, true);
});
