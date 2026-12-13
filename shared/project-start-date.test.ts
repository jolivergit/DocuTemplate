import { test } from "node:test";
import assert from "node:assert/strict";
import { projectStartDateSchema, formatProjectStartDate } from "./project-start-date";
import { insertLeadSchema } from "./schema";
import { setupPatch } from "./project-setup";

test("anticipated start dates accept calendar dates, including leap days, with explicit optional clearing", () => {
  for (const value of ["2026-07-29", "2028-02-29", "0001-01-01", "9999-12-31"])
    assert.equal(projectStartDateSchema.parse(value), value);
  assert.equal(projectStartDateSchema.parse(" 2026-07-29 "), "2026-07-29");
  assert.equal(projectStartDateSchema.parse(" "), null);
  assert.equal(projectStartDateSchema.parse(null), null);
  assert.equal(projectStartDateSchema.parse(undefined), undefined);
  for (const value of ["2026-02-29", "2026-02-30", "2026-04-31", "2026-13-01", "2026-01-00", "0000-01-01",
    "2026-7-9", "07.29.2026", "2026-07-29T00:00:00Z", 20260729, {}, "not a date"])
    assert.equal(projectStartDateSchema.safeParse(value).success, false, JSON.stringify(value));
  assert.equal(insertLeadSchema.parse({ projectName: "Scheduled", anticipatedStartDate: "2026-07-29" }).anticipatedStartDate, "2026-07-29");
  assert(!Object.hasOwn(setupPatch.parse({ version: 1, description: "Unrelated update" }), "anticipatedStartDate"));
});

test("date-only start dates keep their selected calendar day and dotted template format across timezones", () => {
  const original = process.env.TZ;
  try {
    for (const zone of ["UTC", "America/New_York", "Pacific/Honolulu", "Pacific/Auckland"]) {
      process.env.TZ = zone;
      assert.equal(formatProjectStartDate("2026-07-29"), "July 2026");
      assert.equal(formatProjectStartDate("2028-02-29"), "February 2028");
    }
    assert.equal(formatProjectStartDate(null), "");
    assert.equal(formatProjectStartDate(undefined), "");
    assert.equal(formatProjectStartDate(""), "");
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
