import test from "node:test";
import assert from "node:assert/strict";
import { joinContactName, normalizeContactName } from "./contact-names";
import { insertContactSchema } from "./schema";

test("explicit name parts compose without guessing multi-word or single-part names", () => {
  assert.equal(joinContactName(" Mary Ann ", " van den Berg "), "Mary Ann van den Berg");
  assert.equal(joinContactName("Cher", null), "Cher");
  assert.equal(joinContactName(null, "Prince"), "Prince");
  assert.equal(joinContactName("", ""), "");
  const input = { firstName: " Patrick ", lastName: " Murray ", phone: "202.207.3954", mobilePhone: "202.567.8908" };
  const result = insertContactSchema.parse(normalizeContactName(input));
  assert.equal(result.fullName, "Patrick Murray");
  assert.equal(result.firstName, "Patrick"); assert.equal(result.lastName, "Murray");
  assert.equal(result.phone, input.phone); assert.equal(result.mobilePhone, input.mobilePhone);
  assert.equal(input.firstName, " Patrick ", "does not mutate input");
  assert(!insertContactSchema.safeParse(normalizeContactName({ firstName: " ", lastName: "" })).success);
  assert(!insertContactSchema.partial().safeParse({ firstName: 123 }).success);
});

test("legacy names survive metadata edits and explicitly empty name parts without inferred splits", () => {
  const existing = { fullName: "Dr. Mary Ann van den Berg", firstName: null, lastName: null };
  assert.deepEqual(normalizeContactName({ title: "Director" } as { title: string; fullName?: string }, existing), { title: "Director" });
  assert.deepEqual(normalizeContactName({ firstName: "", lastName: null }, existing),
    { firstName: null, lastName: null, fullName: existing.fullName });
  assert.deepEqual(normalizeContactName({ fullName: existing.fullName }, existing), { fullName: existing.fullName });
});

test("partial edits reuse the explicit other component; legacy renames clear obsolete parts", () => {
  const existing = { fullName: "Patrick Murray", firstName: "Patrick", lastName: "Murray" };
  assert.deepEqual(normalizeContactName({ firstName: "Pat" }, existing), { fullName: "Pat Murray", firstName: "Pat", lastName: "Murray" });
  assert.deepEqual(normalizeContactName({ lastName: "Smith" }, existing), { fullName: "Patrick Smith", firstName: "Patrick", lastName: "Smith" });
  assert.deepEqual(normalizeContactName({ fullName: "Another Person" }, existing), { fullName: "Another Person", firstName: null, lastName: null });
});
