// src/lib/plan-limits.ts
// Plan limits for invoiceflow: the Free plan allows 5 invoices per UTC month;
// Pro is unlimited. The quota is consumed INSIDE the same transaction that
// creates the invoice, right after the per-org `nextInvoiceNumber` increment
// (which row-locks the Organization row, serializing concurrent creates for the
// same org). If the Free limit is reached we throw `QuotaExceededError` inside
// the transaction, so the whole transaction rolls back and the invoice number
// counter is NOT burned (numbers stay gapless). Deleting a draft never refunds
// quota.
//
// `Organization` and `UsageCounter` are NOT tenantDb-scoped by design:
// Organization is the tenant root (no orgId column of its own) and
// UsageCounter is an organization-adjacent billing table. Both are accessed
// via raw `db`/`tx` with the org id coming from the tenant guard only.
//
// NOTE: this module imports `@/lib/db` (Prisma with the Postgres adapter), so
// it is NOT safe to import from Client Components. Client Components that only
// need the plan constants / pure helpers should import from "@/lib/plan-constants"
// instead.

import { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";
import {
  FREE_MONTHLY_INVOICE_LIMIT,
  PRO_PRICE_LABEL,
  type InvoiceUsage,
  type Plan,
  evaluateUsage,
  getLimit,
  nextPeriodStart,
  periodKey,
} from "@/lib/plan-constants";

// Re-export the pure plan-limit API for convenience.
export {
  FREE_MONTHLY_INVOICE_LIMIT,
  PRO_PRICE_LABEL,
  type InvoiceUsage,
  type Plan,
  evaluateUsage,
  getLimit,
  nextPeriodStart,
  periodKey,
};

// Thrown inside a transaction to roll back the invoice creation when the free
// limit is reached. Mapped to a friendly result outside the transaction.
export class QuotaExceededError extends Error {
  readonly code = "LIMIT_REACHED";
  constructor(
    public readonly used: number,
    public readonly limit: number,
    public readonly resetsOn: Date,
  ) {
    super("Invoice quota reached");
  }
}

type Tx = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$use" | "$extends">;

/**
 * Consume one invoice quota slot inside the creating transaction.
 * Must be called AFTER the `nextInvoiceNumber` increment (row-lock on the
 * Organization row serializes concurrent creates for the same org).
 * Reads the org's current plan inside the transaction.
 *
 * PRO: increment the counter and allow.
 * FREE: upsert the counter row, then conditionally increment only when under
 * the limit. `updateMany` count 0 => limit reached => throw so the transaction
 * rolls back.
 */
export async function consumeInvoiceQuota(
  tx: Tx,
  { orgId, plan, now }: { orgId: string; plan: Plan; now?: Date },
): Promise<{ ok: true }> {
  const reference = now ?? new Date();
  const period = periodKey(reference);

  if (plan === "PRO") {
    await tx.usageCounter.upsert({
      where: { orgId_period: { orgId, period } },
      create: { orgId, period, invoicesCreated: 1 },
      update: { invoicesCreated: { increment: 1 }, updatedAt: reference },
    });
    return { ok: true };
  }

  // FREE: ensure a row exists for this period, then conditionally increment.
  await tx.usageCounter.upsert({
    where: { orgId_period: { orgId, period } },
    create: { orgId, period, invoicesCreated: 0 },
    update: {},
  });

  const updated = await tx.usageCounter.updateMany({
    where: { orgId, period, invoicesCreated: { lt: FREE_MONTHLY_INVOICE_LIMIT } },
    data: { invoicesCreated: { increment: 1 }, updatedAt: reference },
  });

  if (updated.count === 0) {
    const counter = await tx.usageCounter.findUnique({
      where: { orgId_period: { orgId, period } },
      select: { invoicesCreated: true },
    });
    const used = counter?.invoicesCreated ?? 0;
    throw new QuotaExceededError(used, FREE_MONTHLY_INVOICE_LIMIT, nextPeriodStart(reference));
  }

  return { ok: true };
}

/**
 * Cheap read-only usage snapshot for the UI. Returns the counter for the
 * current UTC month (0 if none exists yet).
 */
export async function getUsage({
  orgId,
  plan,
  now,
}: {
  orgId: string;
  plan: Plan;
  now?: Date;
}): Promise<InvoiceUsage> {
  const reference = now ?? new Date();
  const period = periodKey(reference);
  const counter = await db.usageCounter.findUnique({
    where: { orgId_period: { orgId, period } },
    select: { invoicesCreated: true },
  });
  const used = counter?.invoicesCreated ?? 0;
  return { ...evaluateUsage({ plan, used }), period, resetsOn: nextPeriodStart(reference) };
}
