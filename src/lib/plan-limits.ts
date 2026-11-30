// src/lib/plan-limits.ts
// Plan limits. Enforced by server actions; org plan comes from the guard.
//
// Day 10: Free plan limit 5 invoices/month. Until then this is a stub that
// always returns ok so Day 7 can ship without plan-gating.
export type PlanLimitResult =
  | { ok: true }
  | { ok: false; message: string };

export async function assertCanCreateInvoice(): Promise<PlanLimitResult> {
  // TODO Day 10: Free plan limit 5 invoices/month.
  return { ok: true };
}
