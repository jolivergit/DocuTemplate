import { z } from "zod";

/** A calendar date, never a local timestamp or an inferred document date. */
export const projectStartDateSchema = z.string().trim().refine(value => {
  if (value === "") return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Enter a valid anticipated start date, or leave it blank.")
  .transform(value => value === "" ? null : value).nullable().optional();

export function formatProjectStartDate(value: string | null | undefined): string {
  if (!value) return "";
  const [year, month, day] = value.split("-");
  return `${month}.${day}.${year}`;
}
