import { strict as assert } from "node:assert";
import { test } from "node:test";
import { reimbursableEstimateSchema, formatReimbursableEstimate } from "./reimbursable-estimate";
import { insertLeadSchema, insertProposalSchema } from "./schema";
import { setupPatch } from "./project-setup";

test("optional estimates accept zero and cents, clear explicitly, and reject invalid or negative money", () => {
  for (const value of ["500", " 500.25 ", "0", "0.00", "9999999999.99"])
    assert(reimbursableEstimateSchema.safeParse(value).success, value);
  for (const value of ["-1", "1.234", "NaN", "Infinity", "1e3", "$500", "1,000", "10000000000", 500, {}, []])
    assert.equal(reimbursableEstimateSchema.safeParse(value).success, false, JSON.stringify(value));
  assert.equal(reimbursableEstimateSchema.parse(" "), null);
  assert.equal(reimbursableEstimateSchema.parse(null), null);
  assert.equal(reimbursableEstimateSchema.parse(undefined), undefined);
  assert(!Object.hasOwn(setupPatch.parse({ version: 1, description: "Metadata only" }), "estimatedReimbursableExpenses"));
  assert.equal(insertLeadSchema.parse({ projectName: "Test", estimatedReimbursableExpenses: " 500.50 " }).estimatedReimbursableExpenses, "500.50");
  assert(!Object.hasOwn(insertProposalSchema.parse({ leadId: 1, name: "Test", estimatedReimbursableExpenses: "999" }), "estimatedReimbursableExpenses"),
    "proposal amounts are copied by the server, never accepted as overrides");
});

test("estimate formatting preserves blanks, explicit zero and cents without introducing a fee total", () => {
  assert.equal(formatReimbursableEstimate(null), "");
  assert.equal(formatReimbursableEstimate(undefined), "");
  assert.equal(formatReimbursableEstimate(""), "");
  assert.equal(formatReimbursableEstimate("0.00"), "$0");
  assert.equal(formatReimbursableEstimate("500.00"), "$500");
  assert.equal(formatReimbursableEstimate("500.50"), "$500.50");
  assert.equal(formatReimbursableEstimate("500.25"), "$500.25");
});
