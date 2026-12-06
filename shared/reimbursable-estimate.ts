import { z } from "zod";

/** Optional USD estimate, not actual expenses and never part of a fixed fee. */
export const reimbursableEstimateSchema = z.string().trim().refine(
  value => value === "" || /^\d{1,10}(?:\.\d{1,2})?$/.test(value),
  "Enter a non-negative reimbursable estimate with at most two decimal places, or leave it blank.",
).transform(value => value === "" ? null : value).nullable().optional();

export function formatReimbursableEstimate(value: string | null | undefined): string {
  if (value == null || value.trim() === "") return "";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "";
  return new Intl.NumberFormat("en-US", {
    style: "currency", currency: "USD",
    minimumFractionDigits: Math.round(amount * 100) % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
