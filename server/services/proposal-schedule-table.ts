import type { PhaseRow } from "./google-docs";

const money = (cents: number) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", minimumFractionDigits: cents % 100 === 0 ? 0 : 2, maximumFractionDigits: 2,
}).format(cents / 100);
const cents = (value: string | null): number | null => {
  if (value == null || !/^-?\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const amount = Math.round(Number(value) * 100);
  return Number.isSafeInteger(amount) ? amount : null;
};

/** Financial totals contain fixed amounts only; timeline strings are never summed. */
export function buildScheduleTable(lines: PhaseRow[]): string[][] {
  lines = lines.map(line => ({
    ...line, consultant: line.consultant || (line.feeType ? "Unassigned consultant" : ""),
  }));
  const consultants = Array.from(new Set(lines.map(line => line.consultant).filter(Boolean)));
  const phases = new Map<string, PhaseRow[]>();
  for (const line of lines) {
    // New proposal sources provide identity so same-name phases remain distinct.
    const key = line.phaseId || JSON.stringify([line.phase, line.timeline || ""]);
    phases.set(key, [...(phases.get(key) || []), line]);
  }
  const fixedTotal = (entries: PhaseRow[]) => {
    const fixed = entries.filter(line => line.feeType === "Fixed");
    if (fixed.some(line => cents(line.amount) == null)) return "Incomplete";
    return fixed.length ? money(fixed.reduce((sum, line) => sum + cents(line.amount)!, 0)) : "—";
  };
  const feeCell = (entries: PhaseRow[]) => {
    if (!entries.length) return "—";
    const fixed = entries.filter(line => line.feeType === "Fixed");
    const hourly = entries.filter(line => line.feeType === "Hourly");
    return [
      ...(fixed.length ? [fixedTotal(fixed)] : []),
      ...hourly.map(line => cents(line.amount) == null ? "Hourly (rate not specified)" : `${money(cents(line.amount)!)}/hour`),
      ...(entries.some(line => line.feeType !== "Fixed" && line.feeType !== "Hourly") ? ["Fee not specified"] : []),
    ].join("\n");
  };
  const rows = Array.from(phases.values(), entries => [
    entries[0].phase, entries[0].timeline || "Not specified",
    ...consultants.map(name => feeCell(entries.filter(line => line.consultant === name))),
    fixedTotal(entries),
  ]);
  return [
    ["Phase", "Duration", ...consultants, "Fixed fees"],
    ...rows,
    ["Fixed-fee totals", "Not summed",
      ...consultants.map(name => {
        const entries = lines.filter(line => line.consultant === name);
        return `${fixedTotal(entries)}${entries.some(line => line.feeType === "Hourly") ? "\n+ hourly fees" : ""}`;
      }),
      `${fixedTotal(lines)}${lines.some(line => line.feeType === "Hourly") ? "\n+ hourly fees" : ""}`],
  ];
}
