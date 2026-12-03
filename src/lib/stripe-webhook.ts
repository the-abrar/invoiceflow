// src/lib/stripe-webhook.ts
// Idempotent Stripe event processor: DB logic only, no HTTP, no outbound
// Stripe API calls. Takes a *signature-verified* event and updates
// Organization.plan.
//
// Plan changes happen ONLY here (and in the dev helper `dev:set-plan`).
//
// Platform-level tables: `Organization` and `StripeEvent` are NOT
// tenantDb-scoped by design; they are written only by this webhook handler.
import { db } from "@/lib/db";
import { tenantDb } from "@/lib/tenant-db";
import { calcTotals } from "@/lib/money";
import {
  decideSubscriptionUpdate,
  extractOrgId,
  isStaleEvent,
  type SyncOrg,
} from "@/lib/stripe-sync";
import { markInvoicePaid } from "@/lib/invoice-status";

type StripeEventRow = {
  id: string;
  type: string;
  created: number;
  livemode: boolean;
  data: { object: unknown };
  customer?: string | null;
};

type SubscriptionPayload = {
  id: string;
  status: string;
  metadata: { orgId?: string } | null;
  customer: string | null;
  cancel_at_period_end: boolean;
  client_reference_id: string | null;
  items: { data: Array<{ current_period_end: number }> };
};

type CheckoutSessionPayload = {
  id: string;
  mode: string;
  payment_status: string;
  subscription: string | null;
  customer: string | null;
  metadata: { orgId?: string; invoiceId?: string } | null;
  client_reference_id: string | null;
  payment_intent: string | null;
  amount_total: number;
  currency: string;
};

type PaymentSucceededPayload = {
  id: string;
  payment_intent: string;
  metadata: { orgId?: string; invoiceId?: string } | null;
  customer: string | null;
  amount: number;
};

type ProcessResult = { outcome: "processed" | "duplicate" | "ignored"; reason?: string };

function log(message: string): void {
  console.log(`[stripe-webhook] ${message}`);
}

function isPrismaUniqueViolation(error: unknown): boolean {
  return (error as { code?: string })?.code === "P2002";
}

function eventDate(event: StripeEventRow): Date {
  return new Date((event.created ?? 0) * 1000);
}

function customerOf(event: StripeEventRow): string | null {
  const customer =
    event.customer ??
    (event.data.object as { customer?: string | null } | null)?.customer ??
    null;
  return typeof customer === "string" ? customer : null;
}

/**
 * Load the org by id and cross-check the customer id when the org has one.
 * Mismatch => no org returned (IGNORED, change nothing).
 */
async function resolveOrg(tx: unknown, orgId: string | null, customerId: string | null) {
  if (!orgId) {
    return { org: null as { id: string } | null, reason: "no_org_metadata" as const };
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const org = await (tx as any).organization.findUnique({
    where: { id: orgId },
  });
  if (!org) {
    return { org: null, reason: "no_org_metadata" as const };
  }
  if (org.stripeCustomerId && customerId && org.stripeCustomerId !== customerId) {
    return { org: null, reason: "customer_mismatch" as const };
  }
  return { org, reason: null };
}

async function handleCheckoutSessionCompleted(
  tx: unknown,
  event: StripeEventRow,
): Promise<{ outcome: "processed" | "ignored"; reason?: string | null; orgId?: string | null }> {
  const session = event.data.object as CheckoutSessionPayload;

  // Day 12: route by mode. Subscription checkouts still update Organization.plan;
  // payment checkouts mark the referenced invoice PAID via handleInvoicePaymentCompleted.
  if (session.mode === "payment") {
    return handleInvoicePaymentCompleted(tx, event);
  }
  if (session.mode !== "subscription") {
    return { outcome: "ignored", reason: "unsupported_mode" };
  }
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
    return { outcome: "ignored", reason: "payment_not_paid" };
  }

  const orgId = extractOrgId({
    metadata: session.metadata ?? undefined,
    client_reference_id: session.client_reference_id ?? undefined,
  });
  const customerId = customerOf(event);
  const resolved = await resolveOrg(tx, orgId, customerId);
  if (!resolved.org) {
    return { outcome: "ignored", reason: resolved.reason, orgId };
  }
  const org = resolved.org;

  const now = eventDate(event);
  const data: Record<string, unknown> = {
    plan: "PRO",
    stripeSubscriptionId: session.subscription ?? null,
    planEventAt: now,
  };
  if (!org.stripeCustomerId && customerId) {
    data.stripeCustomerId = customerId;
  }

  // Pre-check: if this subscription already belongs to a different org, ignore
  // it instead of triggering a unique-violation that would abort the transaction.
  const subId = session.subscription ?? null;
  if (subId) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const existing = await (tx as any).organization.findFirst({
      where: { stripeSubscriptionId: subId, NOT: { id: org.id } },
      select: { id: true },
    });
    if (existing) {
      return { outcome: "ignored", reason: "subscription_belongs_to_other_org", orgId: org.id };
    }
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updated = await (tx as any).organization.updateMany({
      where: { id: org.id },
      data,
    });
    if (updated.count === 0) {
      return { outcome: "ignored", reason: "org_not_found", orgId: org.id };
    }
    return { outcome: "processed", orgId: org.id };
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      // stripeSubscriptionId is unique: this subscription already belongs to
      // another org. Do not reassign it; ignore and keep both orgs unchanged.
      return { outcome: "ignored", reason: "subscription_belongs_to_other_org", orgId: org.id };
    }
    throw error;
  }
}

async function handleInvoicePaymentCompleted(
  tx: unknown,
  event: StripeEventRow,
): Promise<{ outcome: "processed" | "ignored"; reason?: string | null; orgId?: string | null }> {
  const session = event.data.object as CheckoutSessionPayload;

  if (session.payment_status !== "paid") {
    return { outcome: "ignored", reason: "payment_not_paid" };
  }

  const invoiceId =
    session.metadata?.invoiceId ?? session.client_reference_id ?? null;
  const orgId = session.metadata?.orgId ?? null;

  if (!invoiceId || !orgId) {
    return { outcome: "ignored", reason: "no_invoice_or_org_metadata" };
  }

  const customerId = customerOf(event);
  const resolved = await resolveOrg(tx, orgId, customerId);
  if (!resolved.org) {
    return { outcome: "ignored", reason: resolved.reason, orgId };
  }

  // Tenant-scoped lookup: the invoice must belong to this org. A cross-org
  // invoice id returns null here -> invoice_not_found_or_cross_org. Loads
  // items so the amount/currency can be cross-checked below.
  const invoice = (await tenantDb(orgId, tx).invoice.findUnique({
    where: { id: invoiceId },
    select: {
      id: true,
      status: true,
      currency: true,
      vatBps: true,
      items: { select: { quantity: true, unitAmount: true } },
    },
  })) as {
    id: string;
    status: string;
    currency: string;
    vatBps: number;
    items: { quantity: number; unitAmount: number }[];
  } | null;
  if (!invoice) {
    return { outcome: "ignored", reason: "invoice_not_found_or_cross_org", orgId };
  }

  // A DRAFT invoice was never sent; a payment completion for it is ignored.
  if (invoice.status === "DRAFT") {
    return { outcome: "ignored", reason: "invoice_not_sent", orgId };
  }

  // Cross-check amount and currency BEFORE marking PAID. A mismatch leaves the
  // invoice SENT, is ignored with reason amount_mismatch, and returns 200.
  const sessionCurrency = String(session.currency ?? "").toLowerCase();
  const expected = calcTotals(
    (invoice.items ?? []).map((i) => ({ quantity: i.quantity, unitAmount: i.unitAmount })),
    invoice.vatBps,
  );
  const amountMismatch =
    sessionCurrency !== invoice.currency.toLowerCase() ||
    (session.amount_total ?? -1) !== expected.total;

  if (amountMismatch) {
    log(`amount_mismatch ${event.id} ${invoiceId}`);
    return { outcome: "ignored", reason: "amount_mismatch", orgId };
  }

  const now = eventDate(event);
  const paymentIntentId = session.payment_intent ?? null;
  const paymentNote = paymentIntentId ? `Stripe payment intent ${paymentIntentId}` : null;

  const result = await markInvoicePaid(tx, {
    orgId,
    invoiceId,
    paidAt: now,
    paymentNote,
    actorUserId: null,
    source: "stripe",
    stripePaymentIntentId: paymentIntentId,
    now,
  });

  if (result.ok) {
    if (result.alreadyPaid) {
      return { outcome: "ignored", reason: "already_paid", orgId };
    }
    return { outcome: "processed", orgId: orgId };
  }
  return { outcome: "ignored", reason: result.error, orgId };
}

async function handlePaymentSucceeded(
  tx: unknown,
  event: StripeEventRow,
): Promise<{ outcome: "processed" | "ignored"; reason?: string | null; orgId?: string | null }> {
  const pi = event.data.object as PaymentSucceededPayload;
  const invoiceId = pi.metadata?.invoiceId ?? null;
  const orgId = pi.metadata?.orgId ?? null;

  if (!invoiceId || !orgId) {
    return { outcome: "ignored", reason: "no_invoice_or_org_metadata" };
  }

  const customerId = customerOf(event);
  const resolved = await resolveOrg(tx, orgId, customerId);
  if (!resolved.org) {
    return { outcome: "ignored", reason: resolved.reason, orgId };
  }

  const invoice = await tenantDb(orgId, tx).invoice.findUnique({
    where: { id: invoiceId },
    select: { id: true, status: true },
  });
  if (!invoice) {
    return { outcome: "ignored", reason: "invoice_not_found_or_cross_org", orgId };
  }

  const now = eventDate(event);
  const result = await markInvoicePaid(tx, {
    orgId,
    invoiceId,
    paidAt: now,
    paymentNote: `Stripe payment intent ${pi.payment_intent}`,
    actorUserId: null,
    source: "stripe",
    stripePaymentIntentId: pi.payment_intent,
    now,
  });

  if (result.ok) {
    return { outcome: "processed", orgId: orgId };
  }
  return { outcome: "ignored", reason: result.error, orgId };
}

async function handleSubscriptionCreatedOrUpdated(
  tx: unknown,
  event: StripeEventRow,
): Promise<{ outcome: "processed" | "ignored"; reason?: string | null; orgId?: string | null }> {
  const sub = event.data.object as SubscriptionPayload;
  const customerId = customerOf(event);

  const orgId =
    extractOrgId({
      metadata: sub.metadata ?? undefined,
      client_reference_id: sub.client_reference_id ?? undefined,
    }) ??
    (customerId ? await orgIdByCustomer(tx, customerId) : null);

  const resolved = await resolveOrg(tx, orgId, customerId);
  if (!resolved.org) {
    return { outcome: "ignored", reason: resolved.reason, orgId };
  }
  const org = resolved.org;

  const syncOrg: SyncOrg = {
    id: org.id,
    plan: org.plan as "FREE" | "PRO",
    stripeCustomerId: org.stripeCustomerId,
    stripeSubscriptionId: org.stripeSubscriptionId,
    planEventAt: org.planEventAt,
    stripeSubscriptionStatus: org.stripeSubscriptionStatus,
    currentPeriodEnd: org.currentPeriodEnd,
    cancelAtPeriodEnd: org.cancelAtPeriodEnd,
  };

  const syncSub: SubscriptionPayload = {
    id: sub.id,
    status: sub.status,
    cancel_at_period_end: sub.cancel_at_period_end,
    client_reference_id: sub.client_reference_id,
    customer: sub.customer,
    metadata: sub.metadata,
    items: { data: sub.items?.data ?? [] },
  };

  const decision = decideSubscriptionUpdate({
    org: syncOrg,
    sub: syncSub,
    eventCreatedAt: eventDate(event),
  });
  if (decision.action === "ignore") {
    return { outcome: "ignored", reason: decision.reason, orgId: org.id };
  }

  const data: Record<string, unknown> = {
    plan: decision.data.plan,
    stripeSubscriptionId: sub.id,
    stripeSubscriptionStatus: sub.status,
    currentPeriodEnd: decision.data.currentPeriodEnd,
    cancelAtPeriodEnd: decision.data.cancelAtPeriodEnd,
    planEventAt: decision.data.planEventAt,
  };

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const updated = await (tx as any).organization.updateMany({
      where: { id: org.id },
      data,
    });
    if (updated.count === 0) {
      return { outcome: "ignored", reason: "org_not_found", orgId: org.id };
    }
    return { outcome: "processed", orgId: org.id };
  } catch (error) {
    if (isPrismaUniqueViolation(error)) {
      return { outcome: "ignored", reason: "subscription_belongs_to_other_org", orgId: org.id };
    }
    throw error;
  }
}

async function handleSubscriptionDeleted(
  tx: unknown,
  event: StripeEventRow,
): Promise<{ outcome: "processed" | "ignored"; reason?: string | null; orgId?: string | null }> {
  const sub = event.data.object as SubscriptionPayload;
  const customerId = customerOf(event);

  const orgId =
    extractOrgId({
      metadata: sub.metadata ?? undefined,
      client_reference_id: sub.client_reference_id ?? undefined,
    }) ??
    (customerId ? await orgIdByCustomer(tx, customerId) : null);

  const resolved = await resolveOrg(tx, orgId, customerId);
  if (!resolved.org) {
    return { outcome: "ignored", reason: resolved.reason, orgId };
  }
  const org = resolved.org;

  // Only downgrade the current subscription (or an org with none). An old
  // subscription's late `deleted` event must never downgrade an org that
  // already has a newer subscription.
  if (org.stripeSubscriptionId && org.stripeSubscriptionId !== sub.id) {
    return { outcome: "ignored", reason: "wrong_subscription", orgId: org.id };
  }
  if (isStaleEvent({ eventCreatedAt: eventDate(event), planEventAt: org.planEventAt })) {
    return { outcome: "ignored", reason: "stale_event", orgId: org.id };
  }

  const data: Record<string, unknown> = {
    plan: "FREE",
    stripeSubscriptionStatus: "canceled",
    cancelAtPeriodEnd: false,
    currentPeriodEnd: null,
    planEventAt: eventDate(event),
  };
  if (org.stripeSubscriptionId === sub.id) {
    data.stripeSubscriptionId = null;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const updated = await (tx as any).organization.updateMany({
    where: { id: org.id },
    data,
  });
  if (updated.count === 0) {
    return { outcome: "ignored", reason: "org_not_found", orgId: org.id };
  }
  return { outcome: "processed", orgId: org.id };
}

async function handleInvoicePaymentFailed(): Promise<{
  outcome: "processed";
  reason: null;
}> {
  // Record the event; the subscription status event (past_due) carries any
  // plan change. No emails today.
  return { outcome: "processed", reason: null };
}

function handleUnhandled(): { outcome: "ignored"; reason: "unhandled_type" } {
  return { outcome: "ignored", reason: "unhandled_type" };
}

type Handler = (tx: unknown, event: StripeEventRow) => Promise<{
  outcome: "processed" | "ignored";
  reason?: string | null;
  orgId?: string | null;
}>;

const HANDLERS: Record<string, Handler> = {
  "checkout.session.completed": handleCheckoutSessionCompleted,
  "invoice.payment_succeeded": handlePaymentSucceeded,
  "customer.subscription.created": handleSubscriptionCreatedOrUpdated,
  "customer.subscription.updated": handleSubscriptionCreatedOrUpdated,
  "customer.subscription.deleted": handleSubscriptionDeleted,
  "invoice.payment_failed": handleInvoicePaymentFailed,
};

/**
 * Process a single verified Stripe event idempotently.
 *
 * Runs in ONE Prisma transaction:
 *   1. Insert a StripeEvent row for the event id (insert-first idempotency).
 *      On Prisma P2002 (already seen) return `duplicate` immediately.
 *   2. Run the type-specific handler inside the same transaction.
 *   3. Set the final outcome on the StripeEvent row.
 *
 * If processing throws, the whole transaction rolls back (the StripeEvent row
 * disappears) and the error propagates so the route returns 500 and Stripe
 * retries. A duplicate delivery waits on the unique row, then gets P2002, so
 * exactly one application occurs even under concurrent delivery.
 */
export async function processStripeEvent(
  event: StripeEventRow,
  { now = new Date() }: { now?: Date } = {},
): Promise<ProcessResult> {
  const result = await db.$transaction(async (tx) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const prismaTx = tx as any;

    // 1. Idempotency: insert-first.
    try {
      await prismaTx.stripeEvent.create({
        data: {
          id: event.id,
          type: event.type,
          orgId: null,
          outcome: "IGNORED",
          reason: null,
          eventCreatedAt: eventDate(event),
          processedAt: now,
        },
      });
    } catch (error) {
      if (isPrismaUniqueViolation(error)) {
        return { outcome: "duplicate" as const };
      }
      throw error;
    }

    // 2. Dispatch the handler inside the same transaction.
    let outcome: "processed" | "ignored" = "ignored";
    let reason: string | null = null;
    let orgId: string | null = null;

    const handler = HANDLERS[event.type] ?? handleUnhandled;
    const handled = await handler(prismaTx, event);
    outcome = handled.outcome;
    reason = handled.reason ?? null;
    orgId = handled.orgId ?? null;

    // 3. Set the final outcome on the row. The DB enum is uppercase
    // (PROCESSED/IGNORED); map the lowercase outcome used in-process.
    const dbOutcome = outcome === "processed" ? "PROCESSED" : "IGNORED";
    await prismaTx.stripeEvent.update({
      where: { id: event.id },
      data: { outcome: dbOutcome, reason, orgId, processedAt: now },
    });

    return { outcome, reason: reason ?? undefined };
  });

  return result;
}

/* ------------------------------------------------------------------ */
/* Helpers below this line are kept separate from the pure core so the    */
/* pure module (`stripe-sync.ts`) has no DB or SDK dependency.          */
/* ------------------------------------------------------------------ */

async function orgIdByCustomer(tx: unknown, customerId: string): Promise<string | null> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const org = await (tx as any).organization.findFirst({
    where: { stripeCustomerId: customerId },
    select: { id: true },
  });
  return (org as { id: string } | null)?.id ?? null;
}
