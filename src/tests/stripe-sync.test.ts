// src/tests/stripe-sync.test.ts
// Pure core unit tests for Stripe subscription -> plan sync.
// No database, no Next.js, no Stripe SDK calls.
import { describe, it, expect } from "vitest";
import {
  planFromSubscriptionStatus,
  extractOrgId,
  isStaleEvent,
  periodEndFromSubscription,
  decideSubscriptionUpdate,
  type SyncOrg,
  type SyncSubscription,
} from "@/lib/stripe-sync";

const now = () => new Date("2026-01-15T12:00:00.000Z");

function org(overrides: Partial<SyncOrg> = {}): SyncOrg {
  return {
    id: "org_1",
    plan: "FREE",
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    planEventAt: null,
    stripeSubscriptionStatus: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    ...overrides,
  };
}

function sub(overrides: Partial<SyncSubscription> = {}): SyncSubscription {
  return {
    id: "sub_1",
    status: "active",
    cancel_at_period_end: false,
    items: { data: [{ current_period_end: 1768473600000 }] }, // 2026-01-15T12:00:00Z
    ...overrides,
  };
}

describe("planFromSubscriptionStatus", () => {
  it("maps active, trialing, past_due to PRO", () => {
    expect(planFromSubscriptionStatus("active")).toBe("PRO");
    expect(planFromSubscriptionStatus("trialing")).toBe("PRO");
    expect(planFromSubscriptionStatus("past_due")).toBe("PRO");
  });

  it("maps canceled, unpaid, incomplete_expired, paused to FREE", () => {
    expect(planFromSubscriptionStatus("canceled")).toBe("FREE");
    expect(planFromSubscriptionStatus("unpaid")).toBe("FREE");
    expect(planFromSubscriptionStatus("incomplete_expired")).toBe("FREE");
    expect(planFromSubscriptionStatus("paused")).toBe("FREE");
  });

  it("returns null for incomplete (payment not completed)", () => {
    expect(planFromSubscriptionStatus("incomplete")).toBeNull();
  });

  it("returns null for unknown statuses", () => {
    expect(planFromSubscriptionStatus("weird_status")).toBeNull();
  });
});

describe("extractOrgId", () => {
  it("prefers metadata.orgId", () => {
    expect(extractOrgId({ metadata: { orgId: "org_abc" } })).toBe("org_abc");
  });

  it("falls back to client_reference_id", () => {
    expect(
      extractOrgId({ metadata: {}, client_reference_id: "org_c_ref" }),
    ).toBe("org_c_ref");
  });

  it("returns null for missing metadata", () => {
    expect(extractOrgId({ client_reference_id: null })).toBeNull();
    expect(extractOrgId(null)).toBeNull();
    expect(extractOrgId({})).toBeNull();
  });

  it("returns null for non-string org id", () => {
    expect(extractOrgId({ metadata: { orgId: 123 as unknown as string } })).toBeNull();
    expect(extractOrgId({ metadata: { orgId: true as unknown as string } })).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(extractOrgId({ metadata: { orgId: "" } })).toBeNull();
  });

  it("rejects oversized and odd charset ids", () => {
    expect(extractOrgId({ metadata: { orgId: "a".repeat(65) } })).toBeNull();
    expect(extractOrgId({ metadata: { orgId: "bad!id" } })).toBeNull();
    expect(extractOrgId({ metadata: { orgId: "dot.id" } })).toBeNull();
  });
});

describe("isStaleEvent", () => {
  const planEventAt = new Date("2026-01-15T12:00:00.000Z");

  it("older event is stale", () => {
    expect(
      isStaleEvent({ eventCreatedAt: new Date("2026-01-14T12:00:00.000Z"), planEventAt }),
    ).toBe(true);
  });

  it("equal timestamp is not stale (event is applied)", () => {
    expect(
      isStaleEvent({ eventCreatedAt: new Date("2026-01-15T12:00:00.000Z"), planEventAt }),
    ).toBe(false);
  });

  it("newer event is not stale", () => {
    expect(
      isStaleEvent({ eventCreatedAt: new Date("2026-01-16T12:00:00.000Z"), planEventAt }),
    ).toBe(false);
  });

  it("missing timestamps are not stale", () => {
    expect(isStaleEvent({ eventCreatedAt: null, planEventAt })).toBe(false);
    expect(isStaleEvent({ eventCreatedAt: now(), planEventAt: null })).toBe(false);
  });
});

describe("decideSubscriptionUpdate", () => {
  it("applies an active subscription to a FREE org", () => {
    const decision = decideSubscriptionUpdate({
      org: org(),
      sub: sub({ status: "active" }),
      eventCreatedAt: now(),
    });
    if (decision.action !== "apply") throw new Error("expected apply");
    expect(decision.data.plan).toBe("PRO");
    expect(decision.data.stripeSubscriptionId).toBe("sub_1");
    expect(decision.data.stripeSubscriptionStatus).toBe("active");
    expect(decision.data.cancelAtPeriodEnd).toBe(false);
    expect(decision.data.planEventAt).toEqual(now());
  });

  it("keep PRO for cancel_at_period_end: true", () => {
    const decision = decideSubscriptionUpdate({
      org: org({ plan: "PRO" }),
      sub: sub({ status: "active", cancel_at_period_end: true }),
      eventCreatedAt: now(),
    });
    if (decision.action !== "apply") throw new Error("expected apply");
    expect(decision.data.plan).toBe("PRO");
    expect(decision.data.cancelAtPeriodEnd).toBe(true);
  });

  it("incomplete results in no change", () => {
    const decision = decideSubscriptionUpdate({
      org: org(),
      sub: sub({ status: "incomplete" }),
      eventCreatedAt: now(),
    });
    expect(decision.action).toBe("ignore");
    if (decision.action === "ignore") {
      expect(decision.reason).toBe("no_plan_change");
    }
  });

  it("canceled results in FREE", () => {
    const decision = decideSubscriptionUpdate({
      org: org({ plan: "PRO" }),
      sub: sub({ status: "canceled" }),
      eventCreatedAt: now(),
    });
    if (decision.action !== "apply") throw new Error("expected apply");
    expect(decision.data.plan).toBe("FREE");
  });

  it("ignores a stale event", () => {
    const decision = decideSubscriptionUpdate({
      org: org({ plan: "PRO", planEventAt: new Date("2026-01-16T12:00:00.000Z") }),
      sub: sub({ status: "active" }),
      eventCreatedAt: new Date("2026-01-15T12:00:00.000Z"),
    });
    expect(decision.action).toBe("ignore");
    if (decision.action === "ignore") {
      expect(decision.reason).toBe("stale_event");
    }
  });

  it("applies an event at equal timestamp (not stale)", () => {
    const decision = decideSubscriptionUpdate({
      org: org({ plan: "FREE", planEventAt: now() }),
      sub: sub({ status: "active" }),
      eventCreatedAt: now(),
    });
    if (decision.action !== "apply") throw new Error("expected apply");
    expect(decision.data.plan).toBe("PRO");
  });

  it("downgrade wins at equal timestamp (FREE over PRO)", () => {
    const decision = decideSubscriptionUpdate({
      org: org({ plan: "PRO", planEventAt: now() }),
      sub: sub({ status: "canceled" }),
      eventCreatedAt: now(),
    });
    if (decision.action !== "apply") throw new Error("expected apply");
    expect(decision.data.plan).toBe("FREE");
  });

  it("ignores an old subscription's late deleted event (different subscription id)", () => {
    const decision = decideSubscriptionUpdate({
      org: org({
        plan: "PRO",
        stripeSubscriptionId: "sub_newer",
      }),
      sub: sub({ id: "sub_older", status: "canceled" }),
      eventCreatedAt: now(),
    });
    expect(decision.action).toBe("ignore");
    if (decision.action === "ignore") {
      expect(decision.reason).toBe("wrong_subscription");
    }
  });

  it("applies a deleted event for the current subscription", () => {
    const decision = decideSubscriptionUpdate({
      org: org({ plan: "PRO", stripeSubscriptionId: "sub_1" }),
      sub: sub({ id: "sub_1", status: "canceled" }),
      eventCreatedAt: now(),
    });
    if (decision.action !== "apply") throw new Error("expected apply");
    expect(decision.data.plan).toBe("FREE");
  });

  it("extracts period end from items.data[0].current_period_end", () => {
    const timestamp = 1768473600000;
    const decision = decideSubscriptionUpdate({
      org: org(),
      sub: sub({ status: "active", items: { data: [{ current_period_end: timestamp }] } }),
      eventCreatedAt: now(),
    });
    if (decision.action !== "apply") throw new Error("expected apply");
    expect(decision.data.currentPeriodEnd).toEqual(new Date(timestamp));
  });

  it("periodEndFromSubscription reads items.data[0].current_period_end", () => {
    expect(
      periodEndFromSubscription(sub({ items: { data: [{ current_period_end: 1768473600000 }] } })),
    ).toEqual(new Date(1768473600000));
    expect(periodEndFromSubscription(sub({ items: { data: [] } }))).toBeNull();
  });

  it("returns null currentPeriodEnd when items are missing", () => {
    const decision = decideSubscriptionUpdate({
      org: org(),
      sub: sub({ status: "active", items: { data: [] } }),
      eventCreatedAt: now(),
    });
    if (decision.action !== "apply") throw new Error("expected apply");
    expect(decision.data.currentPeriodEnd).toBeNull();
  });
});
