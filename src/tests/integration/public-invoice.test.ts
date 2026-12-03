// src/tests/integration/public-invoice.test.ts
// Public invoice page + Pay now via Stripe Checkout (mode: payment) + webhook
// marks invoice PAID + public PDF + share link rotation.
// Runs against the isolated Neon `test` branch (TEST_DATABASE_URL).
// Real signed Stripe payloads are used; no outbound Stripe calls.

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
vi.mock("@/lib/stripe", () => {
  const stripe = new Stripe("sk_test_dummy_integration_secret");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  stripe.checkout.sessions.create = async () => ({ id: "cs_test_mock_session", url: "https://checkout.stripe.com/pay/cs_test_mock_session" } as any);
  return {
    getStripe: () => stripe,
  };
});

import Stripe from "stripe";
import { db } from "@/lib/db";
import { POST } from "@/app/api/webhooks/stripe/route";
import { GET as statusGet } from "@/app/api/invoice/[publicId]/status/route";
import { payInvoiceAction } from "@/app/invoice/[publicId]/actions";
import { auth } from "@/lib/auth";
import { rotatePublicLinkAction } from "@/app/dashboard/[orgSlug]/invoices/actions";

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
const cleanupInvoiceIds: string[] = [];
const cleanupStripeEventIds: string[] = [];

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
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
      ...(stripeCustomerId ? { stripeCustomerId } : {}),
    },
  });
  cleanupOrgIds.push(org.id);
  await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
  return { org, userId: user.id };
}

async function seedClient(orgId: string) {
  const client = await db.client.create({
    data: { orgId, name: `Client ${RUN_SUFFIX}`, email: `client-${RUN_SUFFIX}@example.com` },
  });
  cleanupClientIds.push(client.id);
  return client;
}

async function seedInvoice(
  orgId: string,
  clientId: string,
  { status = "SENT", total = 16000, vatBps = 2000 }: { status?: "SENT" | "PAID" | "DRAFT"; total?: number; vatBps?: number } = {}
) {
  const invoice = await db.invoice.create({
    data: {
      orgId,
      clientId,
      number: 1,
      status,
      currency: "GBP",
      vatBps,
      issueDate: new Date(Date.UTC(2026, 0, 10)),
      dueDate: new Date(Date.UTC(2026, 1, 10)),
      items: {
        create: [{ description: "Consulting", quantity: 1, unitAmount: total, position: 0 }],
      },
    },
  });
  cleanupInvoiceIds.push(invoice.id);
  return invoice;
}

function setSession(user: { id: string; email: string; name: string | null }) {
  mockAuth.mockResolvedValue({ user });
}
function clearSession() {
  mockAuth.mockResolvedValue(null);
}

function signedRequest(event: unknown, opts?: { wrongSecret?: boolean; noSignature?: boolean }): Request {
  const payload = JSON.stringify(event);
  const secret = opts?.wrongSecret ? "whsec_wrong_do_not_use" : WEBHOOK_SECRET;
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const body = payload;
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "content-length": String(Buffer.byteLength(body, "utf8")),
  };
  if (!opts?.noSignature) headers["stripe-signature"] = signature;
  return new Request("http://localhost/api/webhooks/stripe", { method: "POST", headers, body });
}

async function post(event: unknown, opts?: { wrongSecret?: boolean; noSignature?: boolean }) {
  const res = await POST(signedRequest(event, opts) as unknown as NextRequest);
  return { status: res.status, json: await res.json() };
}

function paymentEvent(invoiceId: string, orgId: string, overrides: Partial<{ payment_status: string; id: string; amount_total: number }> = {}) {
  const eventId = overrides.id ?? nextEventId();
  cleanupStripeEventIds.push(eventId);
  return {
    id: eventId,
    type: "checkout.session.completed",
    created: nowSeconds(),
    livemode: false,
    data: {
      object: {
        id: `cs_test_${eventSeq}`,
        mode: "payment",
        currency: "GBP",
        payment_status: overrides.payment_status ?? "paid",
        subscription: null,
        customer: `cus_seed_${RUN_SUFFIX}_${orgSeq}`,
        metadata: { orgId, invoiceId },
        client_reference_id: invoiceId,
        payment_intent: `pi_test_${eventSeq}`,
        amount_total: overrides.amount_total ?? 19200,
      },
    },
  };
}

async function assertInvoicePaid(invoiceId: string) {
  const refreshed = await db.invoice.findUnique({ where: { id: invoiceId }, select: { status: true, stripePaymentIntentId: true, paidAt: true } });
  expect(refreshed!.status).toBe("PAID");
  expect(refreshed!.paidAt).toBeInstanceOf(Date);
}

async function assertStripeEventOutcome(eventId: string, outcome: "PROCESSED" | "IGNORED") {
  const row = await db.stripeEvent.findUnique({ where: { id: eventId }, select: { outcome: true } });
  expect(row?.outcome).toBe(outcome);
}

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  await db.invoiceItem.deleteMany({ where: { invoiceId: { in: cleanupInvoiceIds.filter(isString) } } });
  await db.invoiceEvent.deleteMany({ where: { invoiceId: { in: cleanupInvoiceIds.filter(isString) } } });
  await db.invoice.deleteMany({ where: { id: { in: cleanupInvoiceIds.filter(isString) } } });
  await db.stripeEvent.deleteMany({ where: { id: { in: cleanupStripeEventIds.filter(isString) } } });
  await db.client.deleteMany({ where: { id: { in: cleanupClientIds.filter(isString) } } });
  await db.organization.deleteMany({ where: { id: { in: cleanupOrgIds.filter(isString) } } });
  await db.user.deleteMany({ where: { id: { in: cleanupUserIds.filter(isString) } } });
});

beforeEach(() => {
  clearSession();
});

describe("public invoice (Neon test branch)", () => {
  it("case 1: webhook payment mode marks SENT invoice PAID and stores stripePaymentIntentId", async () => {
    const { org } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "SENT", total: 16000 });

    const event = paymentEvent(invoice.id, org.id);
    const { status } = await post(event);
    expect(status).toBe(200);

    await assertInvoicePaid(invoice.id);
    const refreshed = await db.invoice.findUnique({ where: { id: invoice.id }, select: { stripePaymentIntentId: true } });
    expect(refreshed!.stripePaymentIntentId).toBe(`pi_test_${eventSeq}`);
    await assertStripeEventOutcome(event.id, "PROCESSED");
  });

  it("case 2: webhook payment mode is idempotent — duplicate event is ignored", async () => {
    const { org } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "SENT" });

    const event = paymentEvent(invoice.id, org.id);
    await post(event);
    await post(event); // duplicate

    await assertInvoicePaid(invoice.id);
    const rows = await db.stripeEvent.count({ where: { id: event.id } });
    expect(rows).toBe(1);
    await assertStripeEventOutcome(event.id, "PROCESSED");
  });

  it("case 3: webhook payment mode with unpaid status does NOT mark invoice PAID", async () => {
    const { org } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "SENT" });

    const event = paymentEvent(invoice.id, org.id, { payment_status: "unpaid" });
    const { status } = await post(event);
    expect(status).toBe(200);

    const refreshed = await db.invoice.findUnique({ where: { id: invoice.id }, select: { status: true } });
    expect(refreshed!.status).toBe("SENT");
    await assertStripeEventOutcome(event.id, "IGNORED");
  });

  it("case 4: payInvoiceAction creates a Stripe Checkout session for a payable invoice", async () => {
    const { org, userId } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "SENT", total: 16000 });

    setSession({ id: userId, email: mkEmail("user"), name: "User" });
    const result = await payInvoiceAction(invoice.publicId);
    expect(result.ok).toBe(true);
    expect(result.checkoutUrl).toBeDefined();
    expect(result.checkoutUrl).toContain("checkout.stripe.com");

    // Session id stored on invoice.
    const refreshed = await db.invoice.findUnique({ where: { id: invoice.id }, select: { stripeSessionId: true } });
    expect(refreshed!.stripeSessionId).toBeDefined();
  });

  it("case 5: payInvoiceAction returns NOT_PAYABLE for DRAFT invoice", async () => {
    const { org, userId } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "DRAFT" });

    setSession({ id: userId, email: mkEmail("user"), name: "User" });
    const result = await payInvoiceAction(invoice.publicId);
    expect(result.ok).toBe(false);
    expect(result.error).toBe("NOT_PAYABLE");
  });

  it("case 6: payInvoiceAction returns NOT_PAYABLE for PAID invoice", async () => {
    const { org, userId } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "PAID" });

    setSession({ id: userId, email: mkEmail("user"), name: "User" });
    const result = await payInvoiceAction(invoice.publicId);
    expect(result.ok).toBe(false);
    expect(result.error).toBe("NOT_PAYABLE");
  });

  it("case 7: payInvoiceAction returns NOT_PAYABLE for invoice below min charge", async () => {
    const { org, userId } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "SENT", total: 50 });

    setSession({ id: userId, email: mkEmail("user"), name: "User" });
    const result = await payInvoiceAction(invoice.publicId);
    expect(result.ok).toBe(false);
    expect(result.error).toBe("NOT_PAYABLE");
  });

  it("case 8: payInvoiceAction returns INVALID_LINK for malformed publicId", async () => {
    const { userId } = await seedOrg("FREE");
    setSession({ id: userId, email: mkEmail("user"), name: "User" });
    const result = await payInvoiceAction("not-a-valid-public-id");
    expect(result.ok).toBe(false);
    expect(result.error).toBe("INVALID_LINK");
  });

  it("case 9: payInvoiceAction returns NOT_FOUND for unknown publicId", async () => {
    const { userId } = await seedOrg("FREE");
    setSession({ id: userId, email: mkEmail("user"), name: "User" });
    const result = await payInvoiceAction("0".repeat(64));
    expect(result.ok).toBe(false);
    expect(result.error).toBe("NOT_FOUND");
  });

  it("case 10: status API returns invoice status for valid publicId", async () => {
    const { org } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "SENT" });

    const req = new Request(`http://localhost/api/invoice/${invoice.publicId}/status`);
    const res = await statusGet(req, { params: Promise.resolve({ publicId: invoice.publicId }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.status).toBe("SENT");
    expect(json.paid).toBe(false);
  });

  it("case 11: status API returns paid=true after webhook marks invoice PAID", async () => {
    const { org } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "SENT" });

    const event = paymentEvent(invoice.id, org.id);
    await post(event);

    const req = new Request(`http://localhost/api/invoice/${invoice.publicId}/status`);
    const res = await statusGet(req, { params: Promise.resolve({ publicId: invoice.publicId }) });
    const json = await res.json();
    expect(json.paid).toBe(true);
    expect(json.status).toBe("PAID");
  });

  it("case 12: status API returns 400 for invalid publicId", async () => {
    const req = new Request("http://localhost/api/invoice/invalid/status");
    const res = await statusGet(req, { params: Promise.resolve({ publicId: "invalid" }) });
    expect(res.status).toBe(400);
  });

  it("case 13: rotatePublicLinkAction generates a new publicId (OWNER)", async () => {
    const { org, userId } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "SENT" });
    const oldPublicId = invoice.publicId;

    setSession({ id: userId, email: mkEmail("user"), name: "User" });
    const result = await rotatePublicLinkAction(org.slug, invoice.id);
    expect(result.ok).toBe(true);
    expect(result.publicId).toBeDefined();
    expect(result.publicId).not.toBe(oldPublicId);
    expect(result.publicId!.length).toBe(64);

    // Old publicId no longer resolves.
    const oldInvoice = await db.invoice.findUnique({ where: { publicId: oldPublicId } });
    expect(oldInvoice).toBeNull();

    // New publicId resolves.
    const newInvoice = await db.invoice.findUnique({ where: { publicId: result.publicId! } });
    expect(newInvoice).not.toBeNull();
    expect(newInvoice!.id).toBe(invoice.id);
  });

  it("case 14: rotatePublicLinkAction writes a LINK_ROTATED event", async () => {
    const { org, userId } = await seedOrg("FREE");
    const client = await seedClient(org.id);
    const invoice = await seedInvoice(org.id, client.id, { status: "SENT" });

    setSession({ id: userId, email: mkEmail("user"), name: "User" });
    await rotatePublicLinkAction(org.slug, invoice.id);

    const event = await db.invoiceEvent.findFirst({
      where: { invoiceId: invoice.id, type: "LINK_ROTATED" },
    });
    expect(event).not.toBeNull();
    expect(event!.actorUserId).toBe(userId);
  });

  it("case 15: cross-org — payment webhook for Org A does not affect Org B's invoice", async () => {
    const orgA = await seedOrg("FREE");
    const orgB = await seedOrg("FREE");
    const clientA = await seedClient(orgA.org.id);
    const clientB = await seedClient(orgB.org.id);
    const invoiceA = await seedInvoice(orgA.org.id, clientA.id, { status: "SENT" });
    const invoiceB = await seedInvoice(orgB.org.id, clientB.id, { status: "SENT" });

    const event = paymentEvent(invoiceA.id, orgA.org.id);
    await post(event);

    await assertInvoicePaid(invoiceA.id);
    const refreshedB = await db.invoice.findUnique({ where: { id: invoiceB.id }, select: { status: true } });
    expect(refreshedB!.status).toBe("SENT");
  });

  it("case 16: payment webhook for unknown invoiceId is ignored", async () => {
    const { org } = await seedOrg("FREE");
    const event = paymentEvent("0".repeat(32), org.id);
    const { status } = await post(event);
    expect(status).toBe(200);
    await assertStripeEventOutcome(event.id, "IGNORED");
  });

  it("case 17: payment webhook for invoice owned by a different org (metadata mismatch) is ignored", async () => {
    const orgA = await seedOrg("FREE");
    const orgB = await seedOrg("FREE");
    const clientA = await seedClient(orgA.org.id);
    const invoiceA = await seedInvoice(orgA.org.id, clientA.id, { status: "SENT" });

    // Event names Org B's orgId but Org A's invoiceId.
    const event = paymentEvent(invoiceA.id, orgB.org.id);
    const { status } = await post(event);
    expect(status).toBe(200);

    const refreshed = await db.invoice.findUnique({ where: { id: invoiceA.id }, select: { status: true } });
    expect(refreshed!.status).toBe("SENT");
    await assertStripeEventOutcome(event.id, "IGNORED");
  });
});
