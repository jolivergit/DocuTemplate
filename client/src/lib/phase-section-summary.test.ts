import test from "node:test";
import assert from "node:assert/strict";
import type { WorkPhase } from "../../../shared/project-work";
import { phaseSectionSummary } from "./phase-section-summary";

const phase = (name: string, overrides: Partial<WorkPhase> = {}): WorkPhase => ({
  id: name, name, sortOrder: 0, timeline: null, archived: false, version: 1, feeLines: [], ...overrides,
});
const fee = (feeType: "Fixed" | "Hourly", amount: string | null) => ({
  id: `${feeType}-${amount}`, consultant: "Architecture", feeType, amount, sortOrder: 0,
});

test("handles empty and singular phase summaries without inventing fees", () => {
  assert.equal(phaseSectionSummary([]), "0 active phases");
  assert.equal(phaseSectionSummary([phase("Design")]), "1 active phase · Design");
});

test("uses active phases in saved order, limits names and leaves input unchanged", () => {
  const phases = [phase("Third", { sortOrder: 3 }), phase("Archived", { archived: true, feeLines: [fee("Fixed", "999")] }), phase("Second", { sortOrder: 2 }), phase("First", { sortOrder: 1 })];
  assert.equal(phaseSectionSummary(phases), "3 active phases · First, Second +1 more");
  assert.equal(phases[0].name, "Third");
});

test("shows fixed fees accurately and keeps hourly rates separate", () => {
  assert.equal(phaseSectionSummary([phase("Design", { feeLines: [fee("Fixed", "1000"), fee("Fixed", "250.25"), fee("Hourly", "200")] })]), "1 active phase · $1,250.25 fixed fees · Hourly fees · Design");
});

test("does not invent a total for hourly-only work or omit explicit zero fees", () => {
  assert.equal(phaseSectionSummary([phase("Review", { feeLines: [fee("Hourly", "200")] })]), "1 active phase · Hourly fees · Review");
  assert.equal(phaseSectionSummary([phase("Design", { feeLines: [fee("Fixed", "0")] })]), "1 active phase · $0 fixed fees · Design");
});

test("does not present a partial fixed-fee total as fully priced", () => {
  for (const amount of [null, "", " ", "invalid"]) {
    assert.equal(phaseSectionSummary([phase("Design", { feeLines: [fee("Fixed", "1000"), fee("Fixed", amount)] })]), "1 active phase · Unpriced fixed fees · Design");
  }
});
