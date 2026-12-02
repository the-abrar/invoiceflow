// src/lib/stripe-sync.ts
// Pure core for keeping Organization.plan in sync with Stripe subscriptions.
//
// NO database, NO Next.js, NO Stripe SDK calls. 100% unit-tested.
//
// Status -> plan mapping (documented here so it lives in one place):
//   active, trialing, past_due -> PRO   (past_due keeps access as a grace
//     period; the UI shows a warning banner)
//   canceled, unpaid, incomplete_expired, paused -> FREE
//   incomplete -> null (payment not completed yet, no change)
//   unknown status -> null (no change)
//
// Rationale: a subscription that is `past_due` is still active in Stripe, so
// the org keeps Pro access while the payment issue is resolved. `incomplete`
// means checkout never finished paying, so we must not grant Pro. `paused` /
// `unpaid` / `incomplete_expired` / `canceled` mean no active paid
// subscription, so the org goes back to Free.

type Plan = "FREE" | "PRO";

export type SubscriptionStatus =
  | "active"
  | "canceled"
  | "incomplete"
  | "incomplete_expired"
  | "past_due"
  | "paused"
  | "trialing"
  | "unpaid"
  | string;

// Minimal subscription shape read from the verified event payload.
// The installed Stripe SDK (v23) stores the current period end on the first
// subscription item: `items.data[0].current_period_end` (Unix ms), not on the
// subscription root. `cancel_at_period_end` is on the subscription root.
export interface SyncSubscription {
  id: string;
  status: SubscriptionStatus;
  cancel_at_period_end: boolean;
  items: {
    data: Array<{ current_period_end: number }>;
  };
}

export interface SyncOrg {
  id: string;
  plan: Plan;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  planEventAt: Date | null;
  stripeSubscriptionStatus: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}

type ApplyData = {
  plan: Plan;
  stripeSubscriptionId: string;
  stripeSubscriptionStatus: string;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
  planEventAt: Date;
};

type IgnoreResult = { action: "ignore"; reason: string };
type ApplyResult = { action: "apply"; data: ApplyData };
export type SyncDecision = ApplyResult | IgnoreResult;

const ORG_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * Map a Stripe subscription status to an organization plan.
 * Returns null when the status does not authorize a plan change.
 */
export function planFromSubscriptionStatus(status: SubscriptionStatus): Plan | null {
  switch (status) {
    case "active":
    case "trialing":
    case "past_due":
      return "PRO";
    case "canceled":
    case "unpaid":
    case "incomplete_expired":
    case "paused":
      return "FREE";
    case "incomplete":
      return null;
    default:
      return null;
  }
}

/**
 * Extract an organization id from a Stripe object.
 * Prefers `metadata.orgId`, falls back to `client_reference_id`.
 * Returns null when the value is missing, not a string, or not a sane
 * cuid-like identifier (max 64 chars, alphanumeric/dash/underscore).
 */
export function extractOrgId(obj: {
  metadata?: { orgId?: string } | null;
  client_reference_id?: string | null;
} | null): string | null {
  const candidate =
    obj?.metadata?.orgId ??
    (typeof obj?.client_reference_id === "string" ? obj.client_reference_id : null);
  if (typeof candidate !== "string" || candidate.length === 0) {
    return null;
  }
  if (!ORG_ID_REGEX.test(candidate)) {
    return null;
  }
  return candidate;
}

/**
 * Returns true when the event is strictly older than the last applied
 * plan-affecting event for the org. Equal timestamps are NOT stale: the
 * event is applied (see the downgrade-wins tie-break in decideSubscriptionUpdate).
 */
export function isStaleEvent({
  eventCreatedAt,
  planEventAt,
}: {
  eventCreatedAt: Date | null | undefined;
  planEventAt: Date | null | undefined;
}): boolean {
  if (!eventCreatedAt || !planEventAt) {
    return false;
  }
  return eventCreatedAt.getTime() < planEventAt.getTime();
}

/**
 * Read the current period end from a subscription per the installed SDK shape
 * (`items.data[0].current_period_end`, Unix ms). Returns null when unavailable.
 */
export function periodEndFromSubscription(sub: SyncSubscription): Date | null {
  const raw = sub.items?.data?.[0]?.current_period_end;
  if (typeof raw !== "number" || !Number.isFinite(raw)) {
    return null;
  }
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Decide whether a subscription event should update the org.
 *
 * Ignores when:
 *   - the org already has a different non-null stripeSubscriptionId than the
 *     event's subscription (an old subscription's late `deleted` event must
 *     never downgrade an org that already has a newer subscription);
 *   - the event is stale (strictly older than planEventAt);
 *   - the status maps to no plan change (e.g. `incomplete`, unknown).
 *
 * At equal timestamps the event is applied. A downgrade/cancel (FREE) result
 * wins over an upgrade (PRO) at the same timestamp because the event is
 * applied as-is rather than treating the existing PRO state as newer.
 */
export function decideSubscriptionUpdate({
  org,
  sub,
  eventCreatedAt,
}: {
  org: SyncOrg;
  sub: SyncSubscription;
  eventCreatedAt: Date;
}): SyncDecision {
  // An event for a subscription that is not the org's current subscription
  // must never change the org (old subscription's late deleted event).
  if (
    org.stripeSubscriptionId !== null &&
    org.stripeSubscriptionId !== undefined &&
    org.stripeSubscriptionId !== sub.id
  ) {
    return { action: "ignore", reason: "wrong_subscription" };
  }

  if (isStaleEvent({ eventCreatedAt, planEventAt: org.planEventAt })) {
    return { action: "ignore", reason: "stale_event" };
  }

  const plan = planFromSubscriptionStatus(sub.status);
  if (plan === null) {
    return { action: "ignore", reason: "no_plan_change" };
  }

  return {
    action: "apply",
    data: {
      plan,
      stripeSubscriptionId: sub.id,
      stripeSubscriptionStatus: sub.status,
      currentPeriodEnd: periodEndFromSubscription(sub),
      cancelAtPeriodEnd: !!sub.cancel_at_period_end,
      planEventAt: eventCreatedAt,
    },
  };
}
