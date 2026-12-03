// src/tests/integration/stripe-webhook.test.ts
// Stripe webhook integration tests against the isolated Neon `test` branch.
// Runs sequentially (fileParallelism: false) against TEST_DATABASE_URL.
//
// Real signed payloads are built with `stripe.webhooks.generateTestHeaderString`
// and the route's POST is called directly with a `Request`. The handler makes
// no outbound Stripe calls, so @/lib/stripe is NOT mocked; constructEvent
// verifies locally. STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET are set to dummy
// test values before any module is imported.
import { describe, it, expect, afterAll, vi, beforeEach } from "vitest";
import type { NextRequest } from "next/server";
import type { Mock } from "vitest";

// Dummy test values only. Never real keys.
process.env.STRIPE_SECRET_KEY = "sk_test_dummy_integration_secret";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_integration_secret";

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT_TO:${url}`);
  }),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
// Bypass src/lib/stripe.ts (it imports `server-only`, which vitest cannot
// resolve as a top-level package). Construct the client directly from the
// `stripe` SDK, which makes no network calls for signature verification.
vi.mock("@/lib/stripe", () => ({
  getStripe: () => new Stripe("sk_test_dummy_integration_secret"),
}));

import Stripe from "stripe";
import { db } from "@/lib/db";
import { calcTotals } from "@/lib/money";
import { POST, GET } from "@/app/api/webhooks/stripe/route";
import { auth } from "@/lib/auth";
import { createInvoiceAction } from "@/app/dashboard/[orgSlug]/invoices/actions";

const WEBHOOK_SECRET = "whsec_test_integration_secret";
const stripe = new Stripe("sk_test_dummy_integration_secret");

const mockAuth = auth as unknown as Mock;

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
let emailSeq = 0;
let orgSeq = 0;
let eventSeq = 0;
const mkEmail = (name: string) => `${name}.${emailSeq++}.${RUN_SUFFIX}@example.com`;
const mkOrg = (name: string) => `${name}-${RUN_SUFFIX}-${orgSeq++}`;
const nextEventId = () => `evt_test_${RUN_SUFFIX}_${eventSeq++}`;

const cleanupUserIds: string[] = [];
const cleanupOrgIds: string[] = [];
const cleanupClientIds: string[] = [];
const cleanupStripeEventIds: string[] = [];

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function futureSeconds(): number {
  return Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60;
}

async function hashPassword(password: string) {
  const bcrypt = await import("bcryptjs");
  return bcrypt.default.hash(password, 12);
}

async function seedOrg(plan: "FREE" | "PRO" = "FREE", stripeCustomerId?: string) {
  const hash = await hashPassword(PASSWORD);
  const user = await db.user.create({
    data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash },
  });
  cleanupUserIds.push(user.id);
  const org = await db.organization.create({
    data: {
      name: `Org ${mkOrg("org")}`,
      slug: mkOrg("org"),
      plan,
      stripeCustomerId: stripeCustomerId ?? `cus_seed_${RUN_SUFFIX}_${orgSeq}`,
    },
  });
  cleanupOrgIds.push(org.id);
  await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
  return org;
}

function setSession(user: { id: string; email: string; name: string | null }) {
  mockAuth.mockResolvedValue({ user });
}
function clearSession() {
  mockAuth.mockResolvedValue(null);
}

function signedRequest(event: unknown, opts?: { wrongSecret?: boolean; noSignature?: boolean; tampered?: boolean }): Request {
  const payload = JSON.stringify(event);
  const secret = opts?.wrongSecret ? "whsec_wrong_do_not_use" : WEBHOOK_SECRET;
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
  let body = payload;
  if (opts?.tampered) body = payload + "x";
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(body, "utf8")),
  };
  if (!opts?.noSignature) headers["stripe-signature"] = signature;
  return new Request("http://localhost/api/webhooks/stripe", { method: "POST", headers, body });
}

async function post(event: unknown, opts?: { wrongSecret?: boolean; noSignature?: boolean; tampered?: boolean }) {
  const res = await POST(signedRequest(event, opts) as unknown as NextRequest);
  return { status: res.status, json: await res.json() };
}

function subscriptionEvent(orgId: string, status: string, overrides: Partial<{ customer: string; cancelAtPeriodEnd: boolean; created: number; id: string }> = {}) {
  const eventId = overrides.id ?? nextEventId();
  cleanupStripeEventIds.push(eventId);
  return {
    id: eventId,
    type: "customer.subscription.updated",
    created: overrides.created ?? nowSeconds(),
    livemode: false,
    data: {
      object: {
        id: `sub_transition_${orgId}`,
        status,
        metadata: { orgId },
        customer: overrides.customer ?? `cus_seed_${RUN_SUFFIX}_${orgSeq}`,
        cancel_at_period_end: overrides.cancelAtPeriodEnd ?? false,
        client_reference_id: orgId,
        items: { data: [{ current_period_end: futureSeconds() }] },
      },
    },
  };
}

function checkoutEvent(orgId: string, overrides: Partial<{ mode: string; payment_status: string; subscription: string | null; id: string; created: number; customer: string | null }> = {}) {
  const eventId = overrides.id ?? nextEventId();
  cleanupStripeEventIds.push(eventId);
  return {
    id: eventId,
    type: "checkout.session.completed",
    created: overrides.created ?? nowSeconds(),
    livemode: false,
    data: {
      object: {
        id: `cs_test_${eventSeq}`,
        mode: overrides.mode ?? "subscription",
        payment_status: overrides.payment_status ?? "paid",
        subscription: overrides.subscription ?? `sub_test_${eventSeq}`,
        customer: overrides.customer ?? `cus_seed_${RUN_SUFFIX}_${orgSeq}`,
        metadata: { orgId },
        client_reference_id: orgId,
      },
    },
  };
}

function paymentEvent(
  orgId: string,
  invoiceId: string,
  overrides: Partial<{
    amount_total: number;
    currency: string;
    payment_status: string;
    id: string;
    created: number;
    customer: string | null;
    payment_intent: string | null;
  }> = {},
) {
  const eventId = overrides.id ?? nextEventId();
  cleanupStripeEventIds.push(eventId);
  return {
    id: eventId,
    type: "checkout.session.completed",
    created: overrides.created ?? nowSeconds(),
    livemode: false,
    data: {
      object: {
        id: `cs_pay_${eventId}`,
        mode: "payment",
        payment_status: overrides.payment_status ?? "paid",
        subscription: null,
        customer: overrides.customer ?? `cus_pay_${RUN_SUFFIX}`,
        metadata: { orgId, invoiceId },
        client_reference_id: invoiceId,
        payment_intent: overrides.payment_intent ?? `pi_pay_${eventId}`,
        amount_total: overrides.amount_total ?? 1000,
        currency: overrides.currency ?? "gbp",
      },
    },
  };
}

async function seedSentInvoice(
  orgId: string,
  overrides: {
    currency?: "GBP" | "USD" | "EUR";
    vatBps?: number;
    status?: "SENT" | "DRAFT" | "PAID";
    items: { quantity: number; unitAmount: number }[];
  },
) {
  const totals = calcTotals(overrides.items, overrides.vatBps ?? 2000);
  const client = await db.client.create({
    data: { orgId, name: "Payment Client", email: mkEmail("client") },
  });
  cleanupClientIds.push(client.id);
  const invoice = await db.invoice.create({
    data: {
      orgId,
      clientId: client.id,
      number: 5000 + Math.floor(Math.random() * 1000),
      status: overrides.status ?? "SENT",
      currency: overrides.currency ?? "GBP",
      vatBps: overrides.vatBps ?? 2000,
      issueDate: new Date(),
      dueDate: new Date(Date.now() + 86400000),
      items: { create: overrides.items.map((it, i) => ({ description: "Line", ...it, position: i })) },
    },
    select: { id: true, status: true },
  });
  return { invoiceId: invoice.id, total: totals.total };
}

async function assertOrgPlan(orgId: string, plan: "FREE" | "PRO") {
  const refreshed = await db.organization.findUnique({ where: { id: orgId }, select: { plan: true } });
  expect(refreshed!.plan).toBe(plan);
}

async function assertStripeEventCount(eventId: string, count: number) {
  const rows = await db.stripeEvent.count({ where: { id: eventId } });
  expect(rows).toBe(count);
}

async function assertStripeEventOutcome(eventId: string, outcome: "PROCESSED" | "IGNORED") {
  const row = await db.stripeEvent.findUnique({ where: { id: eventId }, select: { outcome: true } });
  expect(row?.outcome).toBe(outcome);
}

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  await db.stripeEvent.deleteMany({ where: { id: { in: cleanupStripeEventIds.filter(isString) } } });
  await db.invoice.deleteMany({ where: { orgId: { in: cleanupOrgIds.filter(isString) } } });
  await db.client.deleteMany({ where: { id: { in: cleanupClientIds.filter(isString) } } });
  await db.organization.deleteMany({ where: { id: { in: cleanupOrgIds.filter(isString) } } });
  await db.user.deleteMany({ where: { id: { in: cleanupUserIds.filter(isString) } } });
});

beforeEach(() => {
  clearSession();
});

describe("stripe webhooks (Neon test branch)", () => {
  it("case 1: valid signed checkout.session.completed (subscription, paid) puts Org A on PRO; Org B unchanged", async () => {
    const orgA = await seedOrg("FREE", `cus_a_${RUN_SUFFIX}`);
    const orgB = await seedOrg("FREE", `cus_b_${RUN_SUFFIX}`);

    const event = checkoutEvent(orgA.id, { subscription: `sub_a_${RUN_SUFFIX}`, customer: `cus_a_${RUN_SUFFIX}` });
    const { status, json } = await post(event);
    expect(status).toBe(200);
    expect(json.received).toBe(true);

    await assertOrgPlan(orgA.id, "PRO");
    const refreshedA = await db.organization.findUnique({
      where: { id: orgA.id },
      select: { stripeSubscriptionId: true, planEventAt: true, stripeCustomerId: true },
    });
    expect(refreshedA!.stripeSubscriptionId).toBe(`sub_a_${RUN_SUFFIX}`);
    expect(refreshedA!.planEventAt).toBeInstanceOf(Date);
    expect(refreshedA!.stripeCustomerId).toBe(`cus_a_${RUN_SUFFIX}`);

    await assertOrgPlan(orgB.id, "FREE");
    await assertStripeEventOutcome(event.id, "PROCESSED");
    const rowCount = await db.stripeEvent.count({ where: { orgId: orgA.id } });
    expect(rowCount).toBe(1);
  });

  it("case 2: missing / wrong / tampered signature returns 400 and writes nothing", async () => {
    const orgA = await seedOrg("FREE", `cus_c_${RUN_SUFFIX}`);
    const event = checkoutEvent(orgA.id);

    // Missing signature: build a request without the header.
    const payload = JSON.stringify(event);
    const missingReq = new Request("http://localhost/api/webhooks/stripe", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String(Buffer.byteLength(payload, "utf8")),
      },
      body: payload,
    });
    const resMissing = await POST(missingReq as unknown as NextRequest);
    expect(resMissing.status).toBe(400);

    // Wrong signature.
    const resWrong = await post(event, { wrongSecret: true });
    expect(resWrong.status).toBe(400);

    // Tampered payload after signing.
    const resTampered = await post(event, { tampered: true });
    expect(resTampered.status).toBe(400);

    // Bodies contain no stack trace or secret.
    const bodyMissing = await resMissing.text();
    const bodyWrong = resWrong.json;
    const bodyTampered = resTampered.json;
    expect(bodyMissing).not.toMatch(/at /);
    expect(bodyMissing).not.toContain("whsec");
    expect(JSON.stringify(bodyWrong)).not.toContain("whsec");
    expect(JSON.stringify(bodyTampered)).not.toContain("whsec");

    // Nothing written, plan unchanged.
    await assertOrgPlan(orgA.id, "FREE");
    const rowCount = await db.stripeEvent.count({ where: { orgId: orgA.id } });
    expect(rowCount).toBe(0);
  });

  it("case 3: same event id delivered twice -> second is duplicate, one row, plan applied once", async () => {
    const orgA = await seedOrg("FREE", `cus_d_${RUN_SUFFIX}`);
    const event = checkoutEvent(orgA.id, { subscription: `sub_d_${RUN_SUFFIX}`, customer: `cus_d_${RUN_SUFFIX}` });

    const first = await post(event);
    expect(first.status).toBe(200);
    expect(first.json.received).toBe(true);

    const second = await post(event);
    expect(second.status).toBe(200);
    expect(second.json.received).toBe(true);

    await assertOrgPlan(orgA.id, "PRO");
    await assertStripeEventCount(event.id, 1);
    await assertStripeEventOutcome(event.id, "PROCESSED");
  });

  it("case 4: same event delivered 5x in parallel -> exactly one application, one row, all 200", async () => {
    const orgA = await seedOrg("FREE", `cus_e_${RUN_SUFFIX}`);
    const event = checkoutEvent(orgA.id, { subscription: `sub_e_${RUN_SUFFIX}`, customer: `cus_e_${RUN_SUFFIX}` });

    const results = await Promise.all(Array.from({ length: 5 }).map(() => post(event)));
    for (const r of results) {
      expect(r.status).toBe(200);
      expect(r.json.received).toBe(true);
    }

    await assertOrgPlan(orgA.id, "PRO");
    await assertStripeEventCount(event.id, 1);
  });

  it("case 5: customer.subscription.updated status transitions", async () => {
    const orgA = await seedOrg("FREE", `cus_f_${RUN_SUFFIX}`);
    const customerId = `cus_f_${RUN_SUFFIX}`;
    let created = nowSeconds();

    // active -> PRO
    created += 10;
    const ev1 = subscriptionEvent(orgA.id, "active", { customer: customerId, created, id: nextEventId() });
    await post(ev1);
    await assertOrgPlan(orgA.id, "PRO");

    // past_due keeps PRO
    created += 10;
    const ev2 = subscriptionEvent(orgA.id, "past_due", { customer: customerId, created, id: nextEventId() });
    await post(ev2);
    await assertOrgPlan(orgA.id, "PRO");
    const afterPastDue = await db.organization.findUnique({
      where: { id: orgA.id },
      select: { stripeSubscriptionStatus: true, cancelAtPeriodEnd: true },
    });
    expect(afterPastDue!.stripeSubscriptionStatus).toBe("past_due");

    // cancel_at_period_end: true keeps PRO, stores flag and period end
    created += 10;
    const ev3 = subscriptionEvent(orgA.id, "active", { customer: customerId, cancelAtPeriodEnd: true, created, id: nextEventId() });
    await post(ev3);
    await assertOrgPlan(orgA.id, "PRO");
    const afterCancel = await db.organization.findUnique({
      where: { id: orgA.id },
      select: { cancelAtPeriodEnd: true, currentPeriodEnd: true },
    });
    expect(afterCancel!.cancelAtPeriodEnd).toBe(true);
    expect(afterCancel!.currentPeriodEnd).toBeInstanceOf(Date);

    // canceled -> FREE
    created += 10;
    const ev4 = subscriptionEvent(orgA.id, "canceled", { customer: customerId, created, id: nextEventId() });
    await post(ev4);
    await assertOrgPlan(orgA.id, "FREE");

    // unpaid -> FREE (already free)
    created += 10;
    const ev5 = subscriptionEvent(orgA.id, "unpaid", { customer: customerId, created, id: nextEventId() });
    await post(ev5);
    await assertOrgPlan(orgA.id, "FREE");

    // incomplete_expired -> FREE
    created += 10;
    const ev6 = subscriptionEvent(orgA.id, "incomplete_expired", { customer: customerId, created, id: nextEventId() });
    await post(ev6);
    await assertOrgPlan(orgA.id, "FREE");

    // incomplete -> no change
    created += 10;
    const ev7 = subscriptionEvent(orgA.id, "incomplete", { customer: customerId, created, id: nextEventId() });
    const res7 = await post(ev7);
    expect(res7.status).toBe(200);
    await assertOrgPlan(orgA.id, "FREE");
    await assertStripeEventOutcome(ev7.id, "IGNORED");
  });

  it("case 6: customer.subscription.deleted for current subscription downgrades to FREE and keeps stripeCustomerId", async () => {
    const orgA = await seedOrg("PRO", `cus_g_${RUN_SUFFIX}`);
    await db.organization.update({
      where: { id: orgA.id },
      data: { stripeSubscriptionId: `sub_g_${RUN_SUFFIX}`, plan: "PRO" },
    });

    const ev = {
      id: nextEventId(),
      type: "customer.subscription.deleted",
      created: nowSeconds(),
      livemode: false,
      data: {
        object: {
          id: `sub_g_${RUN_SUFFIX}`,
          status: "canceled",
          metadata: { orgId: orgA.id },
          customer: `cus_g_${RUN_SUFFIX}`,
          cancel_at_period_end: false,
          client_reference_id: orgA.id,
          items: { data: [] },
        },
      },
    };
    cleanupStripeEventIds.push(ev.id);

    await post(ev);
    await assertOrgPlan(orgA.id, "FREE");
    const refreshed = await db.organization.findUnique({
      where: { id: orgA.id },
      select: { stripeCustomerId: true, stripeSubscriptionId: true, cancelAtPeriodEnd: true },
    });
    expect(refreshed!.stripeCustomerId).toBe(`cus_g_${RUN_SUFFIX}`);
    expect(refreshed!.stripeSubscriptionId).toBeNull();
    expect(refreshed!.cancelAtPeriodEnd).toBe(false);
    await assertStripeEventOutcome(ev.id, "PROCESSED");
  });

  it("case 7: old subscription's late deleted event does NOT downgrade the org", async () => {
    const orgA = await seedOrg("PRO", `cus_h_${RUN_SUFFIX}`);
    await db.organization.update({
      where: { id: orgA.id },
      data: { stripeSubscriptionId: `sub_h_newer_${RUN_SUFFIX}`, plan: "PRO" },
    });

    const ev = {
      id: nextEventId(),
      type: "customer.subscription.deleted",
      created: nowSeconds(),
      livemode: false,
      data: {
        object: {
          id: `sub_h_older_${RUN_SUFFIX}`,
          status: "canceled",
          metadata: { orgId: orgA.id },
          customer: `cus_h_${RUN_SUFFIX}`,
          cancel_at_period_end: false,
          client_reference_id: orgA.id,
          items: { data: [] },
        },
      },
    };
    cleanupStripeEventIds.push(ev.id);

    await post(ev);
    await assertOrgPlan(orgA.id, "PRO");
    const refreshed = await db.organization.findUnique({
      where: { id: orgA.id },
      select: { stripeSubscriptionId: true },
    });
    expect(refreshed!.stripeSubscriptionId).toBe(`sub_h_newer_${RUN_SUFFIX}`);
    await assertStripeEventOutcome(ev.id, "IGNORED");
  });

  it("case 8: out-of-order - newer canceled then older active stays FREE", async () => {
    const orgA = await seedOrg("FREE", `cus_i_${RUN_SUFFIX}`);
    const customerId = `cus_i_${RUN_SUFFIX}`;
    const subId = `sub_i_${RUN_SUFFIX}`;

    const newer = {
      id: nextEventId(),
      type: "customer.subscription.updated",
      created: nowSeconds() + 100,
      livemode: false,
      data: {
        object: {
          id: subId,
          status: "canceled",
          metadata: { orgId: orgA.id },
          customer: customerId,
          cancel_at_period_end: false,
          client_reference_id: orgA.id,
          items: { data: [{ current_period_end: futureSeconds() }] },
        },
      },
    };
    cleanupStripeEventIds.push(newer.id);
    await post(newer);
    await assertOrgPlan(orgA.id, "FREE");

    const older = {
      id: nextEventId(),
      type: "customer.subscription.updated",
      created: nowSeconds(),
      livemode: false,
      data: {
        object: {
          id: subId,
          status: "active",
          metadata: { orgId: orgA.id },
          customer: customerId,
          cancel_at_period_end: false,
          client_reference_id: orgA.id,
          items: { data: [{ current_period_end: futureSeconds() }] },
        },
      },
    };
    cleanupStripeEventIds.push(older.id);
    const res = await post(older);
    expect(res.status).toBe(200);
    await assertOrgPlan(orgA.id, "FREE");
    await assertStripeEventOutcome(older.id, "IGNORED");
  });

  it("case 9: cross-org safety", async () => {
    const orgA = await seedOrg("FREE", `cus_ja_${RUN_SUFFIX}`);
    const orgB = await seedOrg("FREE", `cus_jb_${RUN_SUFFIX}`);

    const crossOrg = checkoutEvent(orgA.id, {
      subscription: `sub_cross_${RUN_SUFFIX}`,
      customer: `cus_jb_${RUN_SUFFIX}`,
    });
    await post(crossOrg);
    await assertOrgPlan(orgA.id, "FREE");
    await assertOrgPlan(orgB.id, "FREE");
    await assertStripeEventOutcome(crossOrg.id, "IGNORED");

    const unknownOrg = checkoutEvent(`org_unknown_${RUN_SUFFIX}`);
    const resUnknown = await post(unknownOrg);
    expect(resUnknown.status).toBe(200);
    await assertStripeEventOutcome(unknownOrg.id, "IGNORED");

    const noMeta = {
      id: nextEventId(),
      type: "customer.subscription.updated",
      created: nowSeconds(),
      livemode: false,
      data: {
        object: {
          id: `sub_nometa_${RUN_SUFFIX}`,
          status: "active",
          metadata: {},
          customer: null,
          client_reference_id: null,
          items: { data: [] },
        },
      },
    };
    cleanupStripeEventIds.push(noMeta.id);
    const resNoMeta = await post(noMeta);
    expect(resNoMeta.status).toBe(200);
    await assertStripeEventOutcome(noMeta.id, "IGNORED");
  });

  it("case 10: checkout.session.completed mode payment ignored; unpaid subscription checkout does not set PRO", async () => {
    const orgA = await seedOrg("FREE", `cus_k_${RUN_SUFFIX}`);

    const paymentMode = checkoutEvent(orgA.id, { mode: "payment", subscription: null });
    await post(paymentMode);
    await assertOrgPlan(orgA.id, "FREE");
    await assertStripeEventOutcome(paymentMode.id, "IGNORED");

    const unpaid = checkoutEvent(orgA.id, { payment_status: "unpaid", subscription: `sub_k_${RUN_SUFFIX}` });
    await post(unpaid);
    await assertOrgPlan(orgA.id, "FREE");
    await assertStripeEventOutcome(unpaid.id, "IGNORED");
  });

  it("case 11: livemode true event ignored with 200, nothing changes", async () => {
    const orgA = await seedOrg("FREE", `cus_l_${RUN_SUFFIX}`);
    const event = {
      id: nextEventId(),
      type: "customer.subscription.updated",
      created: nowSeconds(),
      livemode: true,
      data: {
        object: {
          id: `sub_l_${RUN_SUFFIX}`,
          status: "active",
          metadata: { orgId: orgA.id },
          customer: `cus_l_${RUN_SUFFIX}`,
          items: { data: [{ current_period_end: futureSeconds() }] },
        },
      },
    };
    cleanupStripeEventIds.push(event.id);
    const res = await post(event);
    expect(res.status).toBe(200);
    await assertOrgPlan(orgA.id, "FREE");
    await assertStripeEventCount(event.id, 0);
  });

  it("case 12: unknown event type returns 200 and records IGNORED unhandled_type", async () => {
    const orgA = await seedOrg("FREE", `cus_m_${RUN_SUFFIX}`);
    const event = {
      id: nextEventId(),
      type: "some.unknown.event",
      created: nowSeconds(),
      livemode: false,
      data: { object: { id: `obj_m_${RUN_SUFFIX}`, metadata: { orgId: orgA.id } } },
    };
    cleanupStripeEventIds.push(event.id);
    const res = await post(event);
    expect(res.status).toBe(200);
    expect(res.json.received).toBe(true);
    await assertOrgPlan(orgA.id, "FREE");
    await assertStripeEventOutcome(event.id, "IGNORED");
    const row = await db.stripeEvent.findUnique({
      where: { id: event.id },
      select: { reason: true },
    });
    expect(row?.reason).toBe("unhandled_type");
  });

  it("case 13: atomic rollback - handler failure returns 500, no row remains, retry succeeds", async () => {
    const orgA = await seedOrg("FREE", `cus_n_${RUN_SUFFIX}`);
    const event = checkoutEvent(orgA.id, { subscription: `sub_n_${RUN_SUFFIX}`, customer: `cus_n_${RUN_SUFFIX}` });
    cleanupStripeEventIds.push(event.id);

    const originalTransaction = db.$transaction.bind(db);
    let failing = false;
    const failingTx = {
      stripeEvent: {
        create: async (): Promise<{ id: string }> => ({ id: "mock" }),
        update: async (): Promise<{ count: number }> => ({ count: 0 }),
      },
      organization: {
        updateMany: async (): Promise<{ count: number }> => {
          throw new Error("simulated handler failure");
        },
      },
    };
    const spy = vi
      .spyOn(db, "$transaction")
      .mockImplementation(async (callback: unknown) => {
        if (failing) {
          return (callback as (tx: typeof failingTx) => unknown)(failingTx);
        }
        return originalTransaction(callback as Parameters<typeof originalTransaction>[0]);
      });

    failing = true;
    const resFail = await post(event);
    expect(resFail.status).toBe(500);
    const rowAfterFail = await db.stripeEvent.findUnique({ where: { id: event.id } });
    expect(rowAfterFail).toBeNull();

    failing = false;
    spy.mockRestore();
    const resRetry = await post(event);
    expect(resRetry.status).toBe(200);
    expect(resRetry.json.received).toBe(true);
    await assertOrgPlan(orgA.id, "PRO");
    const rowAfterRetry = await db.stripeEvent.findUnique({
      where: { id: event.id },
      select: { outcome: true },
    });
    expect(rowAfterRetry?.outcome).toBe("PROCESSED");
  });

  it("case 14: subscription_belongs_to_other_org - unique constraint respected, no crash", async () => {
    const orgA = await seedOrg("FREE", `cus_oa_${RUN_SUFFIX}`);
    const orgB = await seedOrg("FREE", `cus_ob_${RUN_SUFFIX}`);

    const checkoutA = checkoutEvent(orgA.id, { subscription: `sub_o_${RUN_SUFFIX}`, customer: `cus_oa_${RUN_SUFFIX}` });
    await post(checkoutA);
    await assertOrgPlan(orgA.id, "PRO");

    const checkoutB = checkoutEvent(orgB.id, { subscription: `sub_o_${RUN_SUFFIX}`, customer: `cus_ob_${RUN_SUFFIX}` });
    const resB = await post(checkoutB);
    expect(resB.status).toBe(200);
    expect(resB.json.received).toBe(true);
    await assertOrgPlan(orgB.id, "FREE");
    await assertOrgPlan(orgA.id, "PRO");
    await assertStripeEventOutcome(checkoutB.id, "IGNORED");

    const rowB = await db.stripeEvent.findUnique({ where: { id: checkoutB.id }, select: { reason: true } });
    expect(rowB?.reason).toBe("subscription_belongs_to_other_org");
  });

  it("case 15: after webhook upgrade createInvoiceAction allows a 6th invoice; after downgrade the Free limit applies again", async () => {
    const hash = await hashPassword(PASSWORD);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUserIds.push(user.id);
    const org = await db.organization.create({
      data: { name: `Org ${mkOrg("org")}`, slug: mkOrg("org"), plan: "FREE", stripeCustomerId: `cus_15_${RUN_SUFFIX}` },
    });
    cleanupOrgIds.push(org.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
    const client = await db.client.create({ data: { orgId: org.id, name: "Client", email: mkEmail("client") } });
    cleanupClientIds.push(client.id);
    const clientId = client.id;

    const upgrade = checkoutEvent(org.id, { subscription: `sub_15_${RUN_SUFFIX}`, customer: `cus_15_${RUN_SUFFIX}` });
    await post(upgrade);
    await assertOrgPlan(org.id, "PRO");

    setSession({ id: user.id, email: user.email, name: user.name });
    const mkForm = () => {
      const fd = new FormData();
      fd.set("clientId", clientId);
      fd.set("currency", "GBP");
      fd.set("vatBps", "20");
      fd.set("issueDate", "2026-02-01");
      fd.set("dueDate", "2026-02-28");
      fd.set("notes", "");
      fd.set("items", JSON.stringify([{ description: "Consulting", quantity: 2, unitAmountStr: "50.00" }]));
      return fd;
    };

    // PRO: 6 invoices succeed (6th allowed).
    // PRO: 6 invoices succeed (6th allowed).
    for (let i = 1; i <= 6; i++) {
      let threw: string | null = null;
      try {
        await createInvoiceAction(org.slug, undefined, mkForm());
      } catch (error) {
        threw = (error as Error).message;
      }
      expect(threw?.startsWith("REDIRECT_TO:")).toBe(true);
    }
    const invs = await db.invoice.findMany({ where: { orgId: org.id } });
    expect(invs.length).toBe(6);

    // Webhook downgrade -> FREE.
    const downgrade = {
      id: nextEventId(),
      type: "customer.subscription.deleted",
      created: nowSeconds(),
      livemode: false,
      data: {
        object: {
          id: `sub_15_${RUN_SUFFIX}`,
          status: "canceled",
          metadata: { orgId: org.id },
          customer: `cus_15_${RUN_SUFFIX}`,
          cancel_at_period_end: false,
          client_reference_id: org.id,
          items: { data: [] },
        },
      },
    };
    cleanupStripeEventIds.push(downgrade.id);
    await post(downgrade);
    await assertOrgPlan(org.id, "FREE");

    // FREE limit re-applies from the current counter (6 >= 5).
    const result = await createInvoiceAction(org.slug, undefined, mkForm());
    expect(result?.ok).toBe(false);
    expect(result?.error).toBe("LIMIT_REACHED");
    expect(result?.used).toBe(6);
  });

  it("case 16: GET returns 405; oversized body returns 413", async () => {
    const getRes = await GET();
    expect(getRes.status).toBe(405);

    const orgA = await seedOrg("FREE", `cus_p_${RUN_SUFFIX}`);
    const event = checkoutEvent(orgA.id);
    const payload = JSON.stringify(event);
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    const oversized = "x".repeat(2 * 1024 * 1024); // 2 MB
    const res = await POST(
      new Request("http://localhost/api/webhooks/stripe", {
        method: "POST",
        headers: {
          "stripe-signature": signature,
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(oversized, "utf8")),
        },
        body: oversized,
      }) as unknown as NextRequest,
    );
    expect(res.status).toBe(413);
  });

  it("case 17: invoice.payment_failed recorded PROCESSED with no plan change", async () => {
    const orgA = await seedOrg("PRO", `cus_q_${RUN_SUFFIX}`);
    await db.organization.update({
      where: { id: orgA.id },
      data: { stripeSubscriptionId: `sub_q_${RUN_SUFFIX}`, plan: "PRO" },
    });

    const event = {
      id: nextEventId(),
      type: "invoice.payment_failed",
      created: nowSeconds(),
      livemode: false,
      data: { object: { id: `inv_q_${RUN_SUFFIX}`, metadata: { orgId: orgA.id }, customer: `cus_q_${RUN_SUFFIX}` } },
    };
    cleanupStripeEventIds.push(event.id);

    const res = await post(event);
    expect(res.status).toBe(200);
    expect(res.json.received).toBe(true);
    await assertOrgPlan(orgA.id, "PRO");
    await assertStripeEventOutcome(event.id, "PROCESSED");
    const row = await db.stripeEvent.findUnique({ where: { id: event.id }, select: { reason: true } });
    expect(row?.reason).toBeNull();
  });

  it("case 18: checkout.payment amount mismatch ignored; invoice stays SENT; reason amount_mismatch; 200", async () => {
    const orgA = await seedOrg("FREE", `cus_r_${RUN_SUFFIX}`);
    const { invoiceId, total } = await seedSentInvoice(orgA.id, {
      currency: "GBP",
      vatBps: 2000,
      items: [{ quantity: 1, unitAmount: 1000 }],
    });
    // Session total (1300) != server recomputed total.
    const event = paymentEvent(orgA.id, invoiceId, { amount_total: total + 300, currency: "gbp", customer: `cus_r_${RUN_SUFFIX}` });
    const res = await post(event);
    expect(res.status).toBe(200);
    expect(res.json.received).toBe(true);

    const refreshed = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    expect(refreshed!.status).toBe("SENT");
    await assertStripeEventOutcome(event.id, "IGNORED");
    const row = await db.stripeEvent.findUnique({ where: { id: event.id }, select: { reason: true } });
    expect(row?.reason).toBe("amount_mismatch");
  });

  it("case 19: checkout.payment currency mismatch ignored; invoice stays SENT; reason amount_mismatch; 200", async () => {
    const orgA = await seedOrg("FREE", `cus_s_${RUN_SUFFIX}`);
    const unitAmount = 1234;
    const expectedTotal = calcTotals([{ quantity: 1, unitAmount }], 0).total;
    const { invoiceId, total } = await seedSentInvoice(orgA.id, {
      currency: "GBP",
      vatBps: 0,
      items: [{ quantity: 1, unitAmount }],
    });
    expect(total).toBe(expectedTotal);
    // Session currency (usd) != invoice currency (GBP).
    const event = paymentEvent(orgA.id, invoiceId, { amount_total: total, currency: "usd", customer: `cus_s_${RUN_SUFFIX}` });
    const res = await post(event);
    expect(res.status).toBe(200);
    expect(res.json.received).toBe(true);

    const refreshed = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    expect(refreshed!.status).toBe("SENT");
    await assertStripeEventOutcome(event.id, "IGNORED");
    const row = await db.stripeEvent.findUnique({ where: { id: event.id }, select: { reason: true } });
    expect(row?.reason).toBe("amount_mismatch");
  });

  it("case 20: checkout.payment rounding-sensitive exact match succeeds; invoice becomes PAID", async () => {
    const orgA = await seedOrg("FREE", `cus_t_${RUN_SUFFIX}`);
    // subtotal 999, vatBps 2000 -> vat = floor((999*2000+5000)/10000) = 200, total 1199.
    const { invoiceId, total } = await seedSentInvoice(orgA.id, {
      currency: "GBP",
      vatBps: 2000,
      items: [{ quantity: 1, unitAmount: 999 }],
    });
    expect(total).toBe(1199);
    const event = paymentEvent(orgA.id, invoiceId, { amount_total: total, currency: "gbp", customer: `cus_t_${RUN_SUFFIX}` });
    const res = await post(event);
    expect(res.status).toBe(200);
    expect(res.json.received).toBe(true);

    const refreshed = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    expect(refreshed!.status).toBe("PAID");
    await assertStripeEventOutcome(event.id, "PROCESSED");
  });

  it("case 21: checkout.payment for another org's invoice ignored; reason invoice_not_found; 200", async () => {
    const orgA = await seedOrg("FREE", `cus_u_${RUN_SUFFIX}`);
    const orgB = await seedOrg("FREE", `cus_v_${RUN_SUFFIX}`);
    const { invoiceId } = await seedSentInvoice(orgB.id, {
      currency: "GBP",
      vatBps: 0,
      items: [{ quantity: 1, unitAmount: 1000 }],
    });
    // Session metadata orgId = orgA but invoice belongs to orgB.
    const event = paymentEvent(orgA.id, invoiceId, { amount_total: 1000, currency: "gbp", customer: `cus_u_${RUN_SUFFIX}` });
    const res = await post(event);
    expect(res.status).toBe(200);
    expect(res.json.received).toBe(true);

    const refreshed = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    expect(refreshed!.status).toBe("SENT");
    await assertStripeEventOutcome(event.id, "IGNORED");
    const row = await db.stripeEvent.findUnique({ where: { id: event.id }, select: { reason: true } });
    expect(row?.reason).toBe("invoice_not_found");
  });

  it("case 22: checkout.payment for a DRAFT invoice ignored; reason invoice_not_sent; stays DRAFT", async () => {
    const orgA = await seedOrg("FREE", `cus_w_${RUN_SUFFIX}`);
    const { invoiceId } = await seedSentInvoice(orgA.id, {
      currency: "GBP",
      vatBps: 0,
      status: "DRAFT",
      items: [{ quantity: 1, unitAmount: 1000 }],
    });
    const event = paymentEvent(orgA.id, invoiceId, { amount_total: 1000, currency: "gbp", customer: `cus_w_${RUN_SUFFIX}` });
    const res = await post(event);
    expect(res.status).toBe(200);
    expect(res.json.received).toBe(true);

    const refreshed = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    expect(refreshed!.status).toBe("DRAFT");
    await assertStripeEventOutcome(event.id, "IGNORED");
    const row = await db.stripeEvent.findUnique({ where: { id: event.id }, select: { reason: true } });
    expect(row?.reason).toBe("invoice_not_sent");
  });

  it("case 23: checkout.payment for an already-PAID invoice ignored; reason already_paid; no second PAID event", async () => {
    const orgA = await seedOrg("FREE", `cus_x_${RUN_SUFFIX}`);
    const { invoiceId } = await seedSentInvoice(orgA.id, {
      currency: "GBP",
      vatBps: 0,
      items: [{ quantity: 1, unitAmount: 1000 }],
    });

    const first = await post(paymentEvent(orgA.id, invoiceId, { amount_total: 1000, currency: "gbp", customer: `cus_x_${RUN_SUFFIX}` }));
    expect(first.status).toBe(200);
    let refreshed = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    expect(refreshed!.status).toBe("PAID");
    const paidEventsAfterFirst = await db.invoiceEvent.count({
      where: { invoiceId, type: "PAID" },
    });
    expect(paidEventsAfterFirst).toBe(1);

    // A second, different event for the same invoice: already paid.
    const secondEvent = paymentEvent(orgA.id, invoiceId, { amount_total: 1000, currency: "gbp", customer: `cus_x_${RUN_SUFFIX}` });
    const second = await post(secondEvent);
    expect(second.status).toBe(200);
    expect(second.json.received).toBe(true);
    refreshed = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    expect(refreshed!.status).toBe("PAID");
    await assertStripeEventOutcome(secondEvent.id, "IGNORED");
    const secondRow = await db.stripeEvent.findUnique({ where: { id: secondEvent.id }, select: { reason: true } });
    expect(secondRow?.reason).toBe("already_paid");
    const paidEventsAfterSecond = await db.invoiceEvent.count({ where: { invoiceId, type: "PAID" } });
    expect(paidEventsAfterSecond).toBe(1);
  });

  it("case 24: 5 parallel identical checkout.payment events apply the PAID transition once", async () => {
    const orgA = await seedOrg("FREE", `cus_y_${RUN_SUFFIX}`);
    const { invoiceId } = await seedSentInvoice(orgA.id, {
      currency: "USD",
      vatBps: 0,
      items: [{ quantity: 1, unitAmount: 2500 }],
    });
    const event = paymentEvent(orgA.id, invoiceId, { amount_total: 2500, currency: "usd", customer: `cus_y_${RUN_SUFFIX}` });

    const results = await Promise.all(Array.from({ length: 5 }).map(() => post(event)));
    for (const r of results) {
      expect(r.status).toBe(200);
      expect(r.json.received).toBe(true);
    }

    const refreshed = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true } });
    expect(refreshed!.status).toBe("PAID");
    await assertStripeEventCount(event.id, 1);
    await assertStripeEventOutcome(event.id, "PROCESSED");
    const paidEvents = await db.invoiceEvent.count({ where: { invoiceId, type: "PAID" } });
    expect(paidEvents).toBe(1);
  });
});
