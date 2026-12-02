// src/lib/plan-constants.ts
// Pure plan-limit constants and helpers. No database imports, so this module is
// safe to import from Client Components.

export type Plan = "FREE" | "PRO";

export const FREE_MONTHLY_INVOICE_LIMIT = 5;
export const PRO_PRICE_LABEL = "GBP 9 / month"; // display only

export function periodKey(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

export function getLimit(plan: Plan): number | null {
  return plan === "PRO" ? null : FREE_MONTHLY_INVOICE_LIMIT;
}

export function evaluateUsage({
  plan,
  used,
}: {
  plan: Plan;
  used: number;
}): { allowed: boolean; used: number; limit: number | null; remaining: number | null } {
  const limit = getLimit(plan);
  const unlimited = limit === null;
  return {
    allowed: unlimited || used < limit,
    used,
    limit,
    remaining: unlimited ? null : Math.max(0, limit - used),
  };
}

export interface InvoiceUsage {
  used: number;
  limit: number | null;
  remaining: number | null;
  period: string;
  resetsOn: Date;
  allowed: boolean;
}

// First moment of the next UTC month (the quota reset instant).
export function nextPeriodStart(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
}
