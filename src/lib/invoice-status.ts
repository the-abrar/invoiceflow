// src/lib/invoice-status.ts
// Invoice status lifecycle domain logic.
//
// Stored statuses: DRAFT, SENT, PAID. OVERDUE is NEVER stored; it is computed
// by displayStatus (SENT and dueDate < start of today UTC).
//
// Allowed transitions (pure table):
//   DRAFT -> SENT   (send)
//   SENT -> PAID    (mark paid)
//   PAID -> SENT    (revert, OWNER only; clears paidAt)
//   Nothing else.
//
// Every transition is applied with a CONDITIONAL update
// (updateMany { id, status: <expected from-status> }); count 0 means someone
// else changed it, so the result is STALE_STATUS. This makes two concurrent
// sends or mark-paid calls produce exactly one transition and one event.
//
// DB parts take an injectable transaction client `tx` and an injectable `now`
// so they are straightforward to unit-test. All writes go through
// tenantDb(orgId, tx) so the org id always comes from the trusted guard
// context, never from the caller.

import { tenantDb } from "@/lib/tenant-db";
import type { OrgAccessSuccess } from "@/lib/tenant";

export type TransitionFrom = "DRAFT" | "SENT" | "PAID";
export type TransitionTo = "DRAFT" | "SENT" | "PAID";

export const TRANSITIONS: Readonly<Record<TransitionFrom, ReadonlySet<TransitionTo>>> = {
  DRAFT: new Set(["SENT"]),
  SENT: new Set(["PAID"]),
  PAID: new Set(["SENT"]),
} as const;

export function canTransition(from: TransitionFrom, to: TransitionTo): boolean {
  return TRANSITIONS[from]?.has(to) ?? false;
}

export type TransitionResult =
  | { ok: true; alreadyPaid?: true }
  | { ok: false; error: "STALE_STATUS" | "NOT_FOUND" | "INVALID_TRANSITION" };

type InvoiceRepo = {
  updateMany: (args: unknown) => unknown;
  findUnique: (args: unknown) => unknown;
};
type InvoiceEventRepo = {
  create: (args: unknown) => unknown;
};

function asInvoiceRepo(tx: unknown, orgId: string): InvoiceRepo {
  return tenantDb(orgId, tx).invoice as unknown as InvoiceRepo;
}
function asEventRepo(tx: unknown, orgId: string): InvoiceEventRepo {
  return tenantDb(orgId, tx).invoiceEvent as unknown as InvoiceEventRepo;
}

/**
 * Conditional DRAFT -> SENT. Sets sentAt. Writes a SENT event. When `emailed`
 * is true, bumps emailCount and lastEmailedAt. Returns ok or STALE_STATUS.
 */
export async function sendInvoiceTransition(
  tx: unknown,
  ctx: OrgAccessSuccess,
  invoiceId: string,
  { emailed, now = new Date() }: { emailed: boolean; now?: Date }
): Promise<TransitionResult> {
  const orgId = ctx.org.id;
  const invoice = asInvoiceRepo(tx, orgId);
  const event = asEventRepo(tx, orgId);

  const data: Record<string, unknown> = {
    status: "SENT",
    sentAt: now,
  };
  if (emailed) {
    data.lastEmailedAt = now;
    data.emailCount = { increment: 1 };
  }

  const result = await invoice.updateMany({
    where: { id: invoiceId, status: "DRAFT", orgId },
    data,
  });
  if ((result as { count: number }).count === 0) {
    return { ok: false, error: "STALE_STATUS" };
  }

  await event.create({
    data: {
      orgId,
      invoiceId,
      type: "SENT",
      actorUserId: ctx.userId,
      meta: { emailed },
    },
  });

  return { ok: true };
}

/**
 * Conditional SENT -> PAID. Sets paidAt and optional paymentNote. Writes a PAID
 * event. IDEMPOTENT: if the invoice is already PAID, returns { ok: true,
 * alreadyPaid: true } without writing a second event. (Day 11: the Stripe
 * webhook reuses this function, so a duplicate webhook delivery is safe and
 * produces exactly one PAID event.)
 *
 * Takes orgId from the caller's trusted context and still goes through
 * tenantDb(orgId, tx).
 */
export async function markInvoicePaid(
  tx: unknown,
  {
    orgId,
    invoiceId,
    paidAt,
    paymentNote,
    actorUserId,
    source,
    stripePaymentIntentId,
    now = new Date(),
  }: {
    orgId: string;
    invoiceId: string;
    paidAt: Date;
    paymentNote?: string | null;
    actorUserId?: string | null;
    source?: "manual" | "stripe";
    stripePaymentIntentId?: string | null;
    now?: Date;
  }
): Promise<TransitionResult> {
  const invoice = asInvoiceRepo(tx, orgId);
  const event = asEventRepo(tx, orgId);

  const data: Record<string, unknown> = {
    status: "PAID",
    paidAt,
  };
  if (paymentNote !== undefined) {
    data.paymentNote = paymentNote;
  }
  if (stripePaymentIntentId !== undefined) {
    data.stripePaymentIntentId = stripePaymentIntentId;
  }

  const result = await invoice.updateMany({
    where: { id: invoiceId, status: "SENT", orgId },
    data,
  });
  if ((result as { count: number }).count === 1) {
    await event.create({
      data: {
        orgId,
        invoiceId,
        type: "PAID",
        actorUserId: actorUserId ?? null,
        meta: { source: source ?? "manual", paidAt: paidAt.toISOString(), recordedAt: now.toISOString() },
      },
    });
    return { ok: true };
  }

  // Count 0: idempotent retry (already PAID) or someone else changed it.
  const current = (await invoice.findUnique({
    where: { id: invoiceId },
    select: { status: true },
  })) as { status: string } | null;
  if (!current) {
    return { ok: false, error: "NOT_FOUND" };
  }
  if (current.status === "PAID") {
    return { ok: true, alreadyPaid: true };
  }
  return { ok: false, error: "STALE_STATUS" };
}

/**
 * Conditional PAID -> SENT. Clears paidAt and paymentNote. Writes a REVERTED
 * event. OWNER-only in the action layer; the domain function enforces the
 * transition itself.
 */
export async function revertToSent(
  tx: unknown,
  ctx: OrgAccessSuccess,
  invoiceId: string,
  now = new Date()
): Promise<TransitionResult> {
  const orgId = ctx.org.id;
  const invoice = asInvoiceRepo(tx, orgId);
  const event = asEventRepo(tx, orgId);

  const result = await invoice.updateMany({
    where: { id: invoiceId, status: "PAID", orgId },
    data: {
      status: "SENT",
      paidAt: null,
      paymentNote: null,
    },
  });
  if ((result as { count: number }).count === 0) {
    return { ok: false, error: "STALE_STATUS" };
  }

  await event.create({
    data: {
      orgId,
      invoiceId,
      type: "REVERTED",
      actorUserId: ctx.userId,
      meta: { revertedAt: now.toISOString() },
    },
  });

  return { ok: true };
}
