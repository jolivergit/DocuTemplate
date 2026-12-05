import test from "node:test";
import assert from "node:assert/strict";
import { formatProjectSiteAddress } from "./project-site-address";
import { insertLeadSchema } from "./schema";
import { setupPatch } from "./project-setup";

test("site addresses are optional and omitted patches do not clear existing values", () => {
  const created = insertLeadSchema.parse({ projectName: "Practice project" });
  assert(!Object.hasOwn(created, "siteAddressLine1"));
  const patch = setupPatch.parse({ version: 1, description: "Updated description" });
  assert(!Object.hasOwn(patch, "siteAddressLine1"));
  assert(!Object.hasOwn(patch, "siteZip"));
  assert.equal(formatProjectSiteAddress({}), "");
});
test("site address validation trims, clears explicitly, preserves postal strings and rejects malformed input", () => {
  const parsed = setupPatch.parse({ version: 1, siteAddressLine1: " 412 Example St ",
    siteAddressLine2: " ", siteCity: " Washington ", siteState: " DC ", siteZip: " 02003 " });
  assert.equal(parsed.siteAddressLine1, "412 Example St");
  assert.equal(parsed.siteAddressLine2, null);
  assert.equal(parsed.siteZip, "02003");
  assert.equal(formatProjectSiteAddress(parsed), "412 Example St, Washington, DC 02003");
  assert.equal(setupPatch.parse({ version: 1, siteCity: null }).siteCity, null);
  for (const [field, limit] of [["siteAddressLine1", 500], ["siteAddressLine2", 500], ["siteCity", 200], ["siteState", 100], ["siteZip", 32]] as const) {
    assert(!setupPatch.safeParse({ version: 1, [field]: "x".repeat(limit + 1) }).success, field);
    assert(!setupPatch.safeParse({ version: 1, [field]: 123 }).success, field);
  }
});
test("partial site addresses format without undefined values or extra punctuation", () => {
  assert.equal(formatProjectSiteAddress({ siteAddressLine1: "412 Example St", siteAddressLine2: "Suite 200" }), "412 Example St, Suite 200");
  assert.equal(formatProjectSiteAddress({ siteCity: "Washington", siteZip: "20003" }), "Washington, 20003");
  assert.equal(formatProjectSiteAddress({ siteState: "DC", siteZip: "20003" }), "DC 20003");
  assert.equal(formatProjectSiteAddress({ siteAddressLine1: " ", siteCity: null }), "");
});
