import { test } from "node:test";
import assert from "node:assert/strict";
import { parseProjectStartDate, serializeProjectStartDate } from "./project-start-date-input";

test("calendar selections round-trip the chosen local day across timezones and daylight-saving boundaries", () => {
  const original = process.env.TZ;
  try {
    for (const zone of ["UTC", "America/New_York", "Pacific/Honolulu", "Pacific/Auckland"]) {
      process.env.TZ = zone;
      for (const value of ["2026-07-29", "2026-03-08", "2026-11-01", "2028-02-29", "0099-01-01", "0001-01-01", "9999-12-31"]) {
        const selected = parseProjectStartDate(value);
        assert(selected, `${zone}: ${value}`);
        assert.equal(serializeProjectStartDate(selected), value, `${zone}: ${value}`);
        assert.equal(selected.getHours(), 12);
      }
    }
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test("empty or invalid typed dates are not silently turned into a calendar selection", () => {
  for (const value of ["", " ", "2026-02-30", "2026-02-29", "2026-07-", "07/29/2026", "0000-01-01"])
    assert.equal(parseProjectStartDate(value), undefined, value);
  assert.equal(serializeProjectStartDate(new Date(NaN)), undefined);
  assert.equal(serializeProjectStartDate(new Date("+010000-01-01T12:00:00")), undefined);
});
