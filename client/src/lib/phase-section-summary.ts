import type { WorkPhase } from "@shared/project-work";
import { formatCurrencyFlexOrDash } from "./utils";

export function phaseSectionSummary(phases: WorkPhase[]): string {
  const active = phases.filter(phase => !phase.archived).sort((a, b) => a.sortOrder - b.sortOrder);
  const parts = [`${active.length} active ${active.length === 1 ? "phase" : "phases"}`];
  const fees = active.flatMap(phase => phase.feeLines);
  const fixed = fees.filter(fee => fee.feeType === "Fixed");
  if (fixed.length) {
    const amounts = fixed.map(fee => fee.amount?.trim() ? Number(fee.amount) : NaN);
    const total = amounts.reduce((sum, amount) => sum + amount, 0);
    parts.push(amounts.every(amount => Number.isFinite(amount) && amount >= 0) && Number.isFinite(total)
      ? `${formatCurrencyFlexOrDash(total)} fixed fees`
      : "Unpriced fixed fees");
  }
  // Hourly amounts are rates, not part of a fixed-fee total.
  if (fees.some(fee => fee.feeType === "Hourly")) parts.push("Hourly fees");
  if (active.length) {
    const names = active.slice(0, 2).map(phase => phase.name).join(", ");
    parts.push(`${names}${active.length > 2 ? ` +${active.length - 2} more` : ""}`);
  }
  return parts.join(" · ");
}
