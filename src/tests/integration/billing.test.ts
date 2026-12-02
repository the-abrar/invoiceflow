// src/tests/integration/billing.test.ts
// Billing + Free plan limit integration tests against the isolated Neon `test` branch.
// Runs sequentially (fileParallelism: false) against TEST_DATABASE_URL.
// Mocks @/lib/auth, next/cache, next/navigation and @/lib/stripe (Stripe is NEVER
// called for real; the mock records calls and can fail on demand).
import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from "vitest";

// Stripe mock: Stripe is NEVER called for real; the mock records calls and can
// fail on demand. The same vi.fn instances are shared between the factory and
// the test code via closure. Customer creation is idempotent per idempotency key
// (like real Stripe) and returns unique ids so the unique `stripeCustomerId`
// constraint is never violated across tests/orgs.
const customersCreate = vi.fn();
const sessionsCreate = vi.fn();
const portalCreate = vi.fn();
const customerByKey = new Map<string, string>();

customersCreate.mockImplementation(async (_data: unknown, options: unknown) => {
  const key = (options as { idempotencyKey?: string } | undefined)?.idempotencyKey;
  if (key && customerByKey.has(key)) {
    return { id: customerByKey.get(key)! };
  }
  const id = `cus_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  if (key) customerByKey.set(key, id);
  return { id };
});

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(),
}));
vi.mock("next/cache", () => ({
  revalidatePath: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT_TO:${url}`);
  }),
}));
vi.mock("@/lib/stripe", () => ({
  getStripe: vi.fn(() => ({
    customers: { create: customersCreate },
    checkout: { sessions: { create: sessionsCreate } },
    billingPortal: { sessions: { create: portalCreate } },
  })),
  getProPriceId: vi.fn(() => "price_test_pro_monthly"),
}));

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { consumeInvoiceQuota, getUsage } from "@/lib/plan-limits";
import {
  startCheckoutAction,
  openPortalAction,
  type BillingActionResult,
} from "@/app/dashboard/[orgSlug]/billing/actions";
import {
  createInvoiceAction,
  type InvoiceActionState,
} from "@/app/dashboard/[orgSlug]/invoices/actions";
import type { Mock } from "vitest";

const mockAuth = auth as unknown as Mock;

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
let emailSeq = 0;
let slugSeq = 0;
const mkEmail = (name: string) => `${name}.${emailSeq++}.${RUN_SUFFIX}@example.com`;
const mkSlug = (name: string) => `${name}-${RUN_SUFFIX}-${slugSeq++}`;

function setSession(user: { id: string; email: string; name: string | null }) {
  mockAuth.mockResolvedValue({ user });
}
function clearSession() {
  mockAuth.mockResolvedValue(null);
}

function resetStripeMock() {
  customersCreate.mockReset();
  sessionsCreate.mockReset();
  portalCreate.mockReset();
  customerByKey.clear();
  customersCreate.mockImplementation(async (_data: unknown, options: unknown) => {
    const key = (options as { idempotencyKey?: string } | undefined)?.idempotencyKey;
    if (key && customerByKey.has(key)) {
      return { id: customerByKey.get(key)! };
    }
    const id = `cus_test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    if (key) customerByKey.set(key, id);
    return { id };
  });
  sessionsCreate.mockResolvedValue({ url: "https://checkout.stripe.com/mock" });
  portalCreate.mockResolvedValue({ url: "https://portal.stripe.com/mock" });
}

function failStripe() {
  customersCreate.mockRejectedValue(new Error("stripe boom"));
  sessionsCreate.mockRejectedValue(new Error("stripe boom"));
  portalCreate.mockRejectedValue(new Error("stripe boom"));
}

const cleanupInvoices: string[] = [];
const cleanupInvoiceItems: string[] = [];
const cleanupClients: string[] = [];
const cleanupUsers: string[] = [];
const cleanupOrgs: string[] = [];

async function safeDelete(model: keyof typeof db, where: Record<string, unknown>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (db as any)[model].deleteMany({ where }).catch(() => undefined);
}

function assertBillingError(res: BillingActionResult, code: string) {
  expect(res.ok).toBe(false);
  if (!res.ok) {
    expect(res.error).toBe(code);
  }
}

function mkInvoiceForm(clientId: string): FormData {
  const fd = new FormData();
  fd.set("clientId", clientId);
  fd.set("currency", "GBP");
  fd.set("vatBps", "20");
  fd.set("issueDate", "2026-02-01");
  fd.set("dueDate", "2026-02-28");
  fd.set("notes", "");
  const items = JSON.stringify([{ description: "Consulting", quantity: 2, unitAmountStr: "50.00" }]);
  fd.set("items", items);
  return fd;
}

async function createInvoiceViaAction(
  orgSlug: string,
  session: { id: string; email: string; name: string | null } | null,
  formData: FormData
): Promise<InvoiceActionState | null> {
  if (session) setSession(session); else clearSession();
  try {
    const result = await createInvoiceAction(orgSlug, undefined, formData);
    return result as InvoiceActionState;
  } catch (error) {
    const msg = (error as Error).message;
    if (!msg.startsWith("REDIRECT_TO:")) throw error;
    return null;
  }
}

beforeAll(async () => {
  resetStripeMock();
});

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  await safeDelete("invoiceItem", { id: { in: cleanupInvoiceItems.filter(isString) } });
  await safeDelete("invoice", { id: { in: cleanupInvoices.filter(isString) } });
  await safeDelete("client", { id: { in: cleanupClients.filter(isString) } });
  await safeDelete("usageCounter", { orgId: { in: cleanupOrgs.filter(isString) } });
  await safeDelete("membership", { orgId: { in: cleanupOrgs.filter(isString) } });
  await safeDelete("organization", { id: { in: cleanupOrgs.filter(isString) } });
  await safeDelete("user", { id: { in: cleanupUsers.filter(isString) } });
});

beforeEach(() => {
  resetStripeMock();
  mockAuth.mockResolvedValue(null);
});

describe("billing + Free plan limit (Neon test branch)", () => {
  it("case 1: FREE org: 5 invoices succeed, the 6th returns LIMIT_REACHED; rollback keeps numbers gapless", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({
      data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP" },
    });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
    const client = await db.client.create({ data: { orgId: org.id, name: "Client", email: mkEmail("client") } });
    cleanupClients.push(client.id);

    setSession({ id: user.id, email: user.email, name: user.name });

    for (let i = 1; i <= 5; i++) {
      const res = await createInvoiceViaAction(org.slug, { id: user.id, email: user.email, name: user.name }, mkInvoiceForm(client.id));
      expect(res).toBeNull();
    }
    const invs = await db.invoice.findMany({ where: { orgId: org.id }, orderBy: { number: "asc" } });
    expect(invs.length).toBe(5);
    expect(invs.map((i) => i.number)).toEqual([1, 2, 3, 4, 5]);
    cleanupInvoices.push(...invs.map((i) => i.id));

    // 6th -> LIMIT_REACHED.
    const sixth = await createInvoiceViaAction(org.slug, { id: user.id, email: user.email, name: user.name }, mkInvoiceForm(client.id));
    expect(sixth?.ok).toBe(false);
    expect(sixth?.error).toBe("LIMIT_REACHED");
    expect(sixth?.used).toBe(5);
    expect(sixth?.limit).toBe(5);
    expect(sixth?.resetsOn).toBeInstanceOf(Date);
    expect(sixth?.canUpgrade).toBe(true);

    // No 6th row and nextInvoiceNumber was NOT incremented by the failed attempt.
    const after = await db.invoice.findMany({ where: { orgId: org.id } });
    expect(after.length).toBe(5);
    const refreshed = await db.organization.findUnique({ where: { id: org.id }, select: { nextInvoiceNumber: true } });
    expect(refreshed!.nextInvoiceNumber).toBe(6); // 5 successful increments only
  });

  it("case 2: concurrency - 8 simultaneous creates on a FREE org (0 used) -> 5 invoices, 3 LIMIT_REACHED, numbers 1..5, counter=5", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({
      data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP" },
    });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
    const client = await db.client.create({ data: { orgId: org.id, name: "Client", email: mkEmail("client") } });
    cleanupClients.push(client.id);

    setSession({ id: user.id, email: user.email, name: user.name });

    const results = await Promise.all(
      Array.from({ length: 8 }).map(() =>
        createInvoiceViaAction(org.slug, { id: user.id, email: user.email, name: user.name }, mkInvoiceForm(client.id))
      )
    );

    const ok = results.filter((r) => r === null);
    const limited = results.filter((r) => r?.error === "LIMIT_REACHED");
    expect(ok.length).toBe(5);
    expect(limited.length).toBe(3);

    const invs = await db.invoice.findMany({ where: { orgId: org.id }, orderBy: { number: "asc" } });
    expect(invs.length).toBe(5);
    expect(invs.map((i) => i.number)).toEqual([1, 2, 3, 4, 5]);
    cleanupInvoices.push(...invs.map((i) => i.id));

    const current = new Date().toISOString().slice(0, 7);
    const c = await db.usageCounter.findUnique({ where: { orgId_period: { orgId: org.id, period: current } } });
    expect(c?.invoicesCreated).toBe(5);
  });

  it("case 3: deleting a DRAFT does NOT give quota back", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({
      data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP" },
    });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
    const client = await db.client.create({ data: { orgId: org.id, name: "Client", email: mkEmail("client") } });
    cleanupClients.push(client.id);

    setSession({ id: user.id, email: user.email, name: user.name });
    for (let i = 1; i <= 5; i++) {
      const res = await createInvoiceViaAction(org.slug, { id: user.id, email: user.email, name: user.name }, mkInvoiceForm(client.id));
      expect(res).toBeNull();
    }
    const invs = await db.invoice.findMany({ where: { orgId: org.id } });
    cleanupInvoices.push(...invs.map((i) => i.id));

    // Delete one draft -> quota must NOT be refunded.
    await db.invoice.delete({ where: { id: invs[0].id } });
    const sixth = await createInvoiceViaAction(org.slug, { id: user.id, email: user.email, name: user.name }, mkInvoiceForm(client.id));
    expect(sixth?.error).toBe("LIMIT_REACHED");
    expect(sixth?.used).toBe(5);
  });

  it("case 4: month rollover with injectable now - at limit in month X, creating in month X+1 succeeds; year rollover works", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({
      data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP" },
    });
    cleanupOrgs.push(org.id);

    // Seed the current-month counter at the limit.
    const current = new Date();
    const currentPeriod = `${current.getUTCFullYear()}-${String(current.getUTCMonth() + 1).padStart(2, "0")}`;
    await db.usageCounter.create({
      data: { orgId: org.id, period: currentPeriod, invoicesCreated: 5 },
    });

    // Consume in the next month -> new period row, allowed.
    const next = new Date(Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1));
    await db.$transaction(async (tx) => {
      await consumeInvoiceQuota(tx, { orgId: org.id, plan: "FREE", now: next });
    });
    const nextPeriod = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`;
    const nextCounter = await db.usageCounter.findUnique({ where: { orgId_period: { orgId: org.id, period: nextPeriod } } });
    expect(nextCounter?.invoicesCreated).toBe(1);

    // Year rollover: Dec 31 23:59:59 UTC at limit -> Jan 1 00:00:00 next year succeeds.
    const yearOrg = await db.organization.create({
      data: { name: `Year Org ${RUN_SUFFIX}`, slug: mkSlug("year-org"), plan: "FREE", defaultCurrency: "GBP" },
    });
    cleanupOrgs.push(yearOrg.id);
    await db.usageCounter.create({
      data: { orgId: yearOrg.id, period: "2026-12", invoicesCreated: 5 },
    });
    const newYear = new Date(Date.UTC(2027, 0, 1, 0, 0, 0));
    await db.$transaction(async (tx) => {
      await consumeInvoiceQuota(tx, { orgId: yearOrg.id, plan: "FREE", now: newYear });
    });
    const yCounter = await db.usageCounter.findUnique({ where: { orgId_period: { orgId: yearOrg.id, period: "2027-01" } } });
    expect(yCounter?.invoicesCreated).toBe(1);
  });

  it("case 5: PRO org unlimited; switching PRO->FREE re-applies the limit from the current counter", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({
      data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "PRO", defaultCurrency: "GBP" },
    });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
    const client = await db.client.create({ data: { orgId: org.id, name: "Client", email: mkEmail("client") } });
    cleanupClients.push(client.id);

    setSession({ id: user.id, email: user.email, name: user.name });
    const created: string[] = [];
    for (let i = 1; i <= 8; i++) {
      const res = await createInvoiceViaAction(org.slug, { id: user.id, email: user.email, name: user.name }, mkInvoiceForm(client.id));
      expect(res).toBeNull();
      if (res?.invoiceId) created.push(res.invoiceId);
    }
    cleanupInvoices.push(...created);

    // Counter still increments for PRO.
    const period = new Date().toISOString().slice(0, 7);
    const counter = await db.usageCounter.findUnique({ where: { orgId_period: { orgId: org.id, period } } });
    expect(counter?.invoicesCreated).toBe(8);

    // Switch to FREE via raw db; limit re-applies from the current counter (8 >= 5).
    await db.organization.update({ where: { id: org.id }, data: { plan: "FREE" } });
    const blocked = await createInvoiceViaAction(org.slug, { id: user.id, email: user.email, name: user.name }, mkInvoiceForm(client.id));
    expect(blocked?.error).toBe("LIMIT_REACHED");
    expect(blocked?.used).toBe(8);
  });

  it("case 6: quota is per org; Org A at the limit does not affect Org B", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const uA = await db.user.create({ data: { email: mkEmail("owner-a"), name: "Owner A", passwordHash: hash } });
    const uB = await db.user.create({ data: { email: mkEmail("owner-b"), name: "Owner B", passwordHash: hash } });
    cleanupUsers.push(uA.id, uB.id);
    const orgA = await db.organization.create({
      data: { name: `Org A ${RUN_SUFFIX}`, slug: mkSlug("org-a"), plan: "FREE", defaultCurrency: "GBP" },
    });
    const orgB = await db.organization.create({
      data: { name: `Org B ${RUN_SUFFIX}`, slug: mkSlug("org-b"), plan: "FREE", defaultCurrency: "GBP" },
    });
    cleanupOrgs.push(orgA.id, orgB.id);
    await db.membership.create({ data: { userId: uA.id, orgId: orgA.id, role: "OWNER" } });
    await db.membership.create({ data: { userId: uB.id, orgId: orgB.id, role: "OWNER" } });
    const clientA = await db.client.create({ data: { orgId: orgA.id, name: "Client A", email: mkEmail("client-a") } });
    const clientB = await db.client.create({ data: { orgId: orgB.id, name: "Client B", email: mkEmail("client-b") } });
    cleanupClients.push(clientA.id, clientB.id);

    setSession({ id: uA.id, email: uA.email, name: uA.name });
    for (let i = 1; i <= 5; i++) {
      const res = await createInvoiceViaAction(orgA.slug, { id: uA.id, email: uA.email, name: uA.name }, mkInvoiceForm(clientA.id));
      expect(res).toBeNull();
    }
    const blockedA = await createInvoiceViaAction(orgA.slug, { id: uA.id, email: uA.email, name: uA.name }, mkInvoiceForm(clientA.id));
    expect(blockedA?.error).toBe("LIMIT_REACHED");

    // Org B unaffected.
    setSession({ id: uB.id, email: uB.email, name: uB.name });
    const okB = await createInvoiceViaAction(orgB.slug, { id: uB.id, email: uB.email, name: uB.name }, mkInvoiceForm(clientB.id));
    expect(okB).toBeNull();
    const invB = await db.invoice.findMany({ where: { orgId: orgB.id } });
    cleanupInvoices.push(...invB.map((i) => i.id));
    expect(invB.length).toBe(1);

    const invA = await db.invoice.findMany({ where: { orgId: orgA.id } });
    cleanupInvoices.push(...invA.map((i) => i.id));
    expect(invA.length).toBe(5);
  });

  it("case 7: canUpgrade true for OWNER, false for MEMBER; MEMBER can create while under the limit", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const owner = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    const member = await db.user.create({ data: { email: mkEmail("member"), name: "Member", passwordHash: hash } });
    cleanupUsers.push(owner.id, member.id);
    const org = await db.organization.create({ data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP" } });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: owner.id, orgId: org.id, role: "OWNER" } });
    await db.membership.create({ data: { userId: member.id, orgId: org.id, role: "MEMBER" } });
    const client = await db.client.create({ data: { orgId: org.id, name: "Client", email: mkEmail("client") } });
    cleanupClients.push(client.id);

    // MEMBER creates while under the limit -> ok.
    setSession({ id: member.id, email: member.email, name: member.name });
    for (let i = 1; i <= 4; i++) {
      const res = await createInvoiceViaAction(org.slug, { id: member.id, email: member.email, name: member.name }, mkInvoiceForm(client.id));
      expect(res).toBeNull();
    }

    // OWNER hits the 5th.
    setSession({ id: owner.id, email: owner.email, name: owner.name });
    const fifth = await createInvoiceViaAction(org.slug, { id: owner.id, email: owner.email, name: owner.name }, mkInvoiceForm(client.id));
    expect(fifth).toBeNull();

    // MEMBER at the limit -> LIMIT_REACHED, canUpgrade false.
    setSession({ id: member.id, email: member.email, name: member.name });
    const blockedMember = await createInvoiceViaAction(org.slug, { id: member.id, email: member.email, name: member.name }, mkInvoiceForm(client.id));
    expect(blockedMember?.error).toBe("LIMIT_REACHED");
    expect(blockedMember?.canUpgrade).toBe(false);

    // OWNER at the limit -> LIMIT_REACHED, canUpgrade true.
    setSession({ id: owner.id, email: owner.email, name: owner.name });
    const blockedOwner = await createInvoiceViaAction(org.slug, { id: owner.id, email: owner.email, name: owner.name }, mkInvoiceForm(client.id));
    expect(blockedOwner?.error).toBe("LIMIT_REACHED");
    expect(blockedOwner?.canUpgrade).toBe(true);
    const invs = await db.invoice.findMany({ where: { orgId: org.id } });
    cleanupInvoices.push(...invs.map((i) => i.id));
  });

  it("case 8: startCheckoutAction - OWNER redirect, Stripe called with server price + orgId metadata", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({
      data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP", contactEmail: "org@example.com" },
    });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });

    setSession({ id: user.id, email: user.email, name: user.name });

    let threw: string | null = null;
    try {
      await startCheckoutAction(org.slug);
    } catch (error) {
      threw = (error as Error).message;
    }
    expect(threw?.startsWith("REDIRECT_TO:")).toBe(true);
    const url = threw!.replace("REDIRECT_TO:", "");
    // Redirects to the mocked Stripe Checkout session URL.
    expect(url).toBe("https://checkout.stripe.com/mock");

    expect(sessionsCreate).toHaveBeenCalledTimes(1);
    const call = sessionsCreate.mock.calls[0][0];
    expect(call.mode).toBe("subscription");
    expect(call.line_items[0].price).toBe("price_test_pro_monthly"); // price from env, not the client
    expect(call.line_items[0].quantity).toBe(1);
    expect(call.client_reference_id).toBe(org.id); // org id from the guard
    expect(call.metadata.orgId).toBe(org.id);
    expect(call.subscription_data.metadata.orgId).toBe(org.id);
    expect(call.success_url).toBe(`${process.env.AUTH_URL ?? "http://localhost:3000"}/dashboard/${org.slug}/billing?checkout=success`);
    expect(call.cancel_url).toBe(`${process.env.AUTH_URL ?? "http://localhost:3000"}/dashboard/${org.slug}/billing?checkout=cancelled`);
    expect(call.allow_promotion_codes).toBe(false);

    // The org now has a stored stripeCustomerId (created with an idempotency key).
    const refreshed = await db.organization.findUnique({ where: { id: org.id }, select: { stripeCustomerId: true } });
    expect(typeof refreshed!.stripeCustomerId).toBe("string");
    expect(refreshed!.stripeCustomerId!.startsWith("cus_test_")).toBe(true);
    expect(customersCreate).toHaveBeenCalledTimes(1);
    expect(customersCreate.mock.calls[0][1]?.idempotencyKey).toBe(`if_customer_${org.id}`);
  });

  it("case 9: MEMBER FORBIDDEN, non-member NOT_FOUND, unauthenticated UNAUTHENTICATED; Stripe never called", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const owner = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    const member = await db.user.create({ data: { email: mkEmail("member"), name: "Member", passwordHash: hash } });
    const nonMember = await db.user.create({ data: { email: mkEmail("nonmember"), name: "NonMember", passwordHash: hash } });
    cleanupUsers.push(owner.id, member.id, nonMember.id);
    const org = await db.organization.create({ data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP" } });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: owner.id, orgId: org.id, role: "OWNER" } });
    await db.membership.create({ data: { userId: member.id, orgId: org.id, role: "MEMBER" } });

    // MEMBER -> FORBIDDEN.
    setSession({ id: member.id, email: member.email, name: member.name });
    assertBillingError(await startCheckoutAction(org.slug), "FORBIDDEN");

    // non-member -> NOT_FOUND.
    setSession({ id: nonMember.id, email: nonMember.email, name: nonMember.name });
    assertBillingError(await startCheckoutAction(org.slug), "NOT_FOUND");

    // unauthenticated -> UNAUTHENTICATED.
    clearSession();
    assertBillingError(await startCheckoutAction(org.slug), "UNAUTHENTICATED");

    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(customersCreate).not.toHaveBeenCalled();
  });

  it("case 10: already PRO returns ALREADY_PRO and Stripe is not called", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({ data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "PRO", defaultCurrency: "GBP" } });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });

    setSession({ id: user.id, email: user.email, name: user.name });
    const res = await startCheckoutAction(org.slug);
    assertBillingError(res, "ALREADY_PRO");
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(customersCreate).not.toHaveBeenCalled();
  });

  it("case 11: customer creation is race-safe - one stripeCustomerId stored, idempotency key passed", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({ data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP" } });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });

    setSession({ id: user.id, email: user.email, name: user.name });

    const results = await Promise.all([
      startCheckoutAction(org.slug).catch((e) => ({ thrown: (e as Error).message })),
      startCheckoutAction(org.slug).catch((e) => ({ thrown: (e as Error).message })),
    ]);
    const redirects = results.filter((r) => "thrown" in r && typeof r.thrown === "string" && r.thrown!.startsWith("REDIRECT_TO:"));
    expect(redirects.length).toBe(2);

    const refreshed = await db.organization.findUnique({ where: { id: org.id }, select: { stripeCustomerId: true } });
    expect(typeof refreshed!.stripeCustomerId).toBe("string");
    expect(refreshed!.stripeCustomerId!.startsWith("cus_test_")).toBe(true);
    // The idempotency key derived from the org id is passed on every call.
    expect(customersCreate).toHaveBeenCalled();
    for (const call of customersCreate.mock.calls) {
      expect(call[1]?.idempotencyKey).toBe(`if_customer_${org.id}`);
    }
    // Exactly one customer id is stored (race-safe, no duplicates).
    expect(refreshed!.stripeCustomerId).toBeTruthy();
  });

  it("case 12: openPortalAction - OWNER with customer redirect; without customer friendly error; MEMBER FORBIDDEN; own customer only", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const ownerA = await db.user.create({ data: { email: mkEmail("owner-a"), name: "Owner A", passwordHash: hash } });
    const memberA = await db.user.create({ data: { email: mkEmail("member-a"), name: "Member A", passwordHash: hash } });
    const ownerB = await db.user.create({ data: { email: mkEmail("owner-b"), name: "Owner B", passwordHash: hash } });
    cleanupUsers.push(ownerA.id, memberA.id, ownerB.id);
    const orgA = await db.organization.create({ data: { name: `Org A ${RUN_SUFFIX}`, slug: mkSlug("org-a"), plan: "FREE", defaultCurrency: "GBP" } });
    const orgB = await db.organization.create({ data: { name: `Org B ${RUN_SUFFIX}`, slug: mkSlug("org-b"), plan: "FREE", defaultCurrency: "GBP" } });
    cleanupOrgs.push(orgA.id, orgB.id);
    await db.membership.create({ data: { userId: ownerA.id, orgId: orgA.id, role: "OWNER" } });
    await db.membership.create({ data: { userId: memberA.id, orgId: orgA.id, role: "MEMBER" } });
    await db.membership.create({ data: { userId: ownerB.id, orgId: orgB.id, role: "OWNER" } });

    // OWNER starts checkout for orgA (creates + stores a customer), then opens the portal.
    setSession({ id: ownerA.id, email: ownerA.email, name: ownerA.name });
    try {
      await startCheckoutAction(orgA.slug);
    } catch {}
    const customerA = (await db.organization.findUnique({ where: { id: orgA.id }, select: { stripeCustomerId: true } }))!.stripeCustomerId;
    expect(typeof customerA).toBe("string");

    let threw: string | null = null;
    try {
      await openPortalAction(orgA.slug);
    } catch (error) {
      threw = (error as Error).message;
    }
    expect(threw!.startsWith("REDIRECT_TO:")).toBe(true);
    expect(portalCreate).toHaveBeenCalledTimes(1);
    expect(portalCreate.mock.calls[0][0].customer).toBe(customerA);
    expect(portalCreate.mock.calls[0][0].return_url).toContain(`/dashboard/${orgA.slug}/billing`);

    // Org A cannot open Org B's portal (ownerA is not a member of orgB -> NOT_FOUND).
    assertBillingError(await openPortalAction(orgB.slug), "NOT_FOUND");

    // MEMBER of orgA -> FORBIDDEN.
    setSession({ id: memberA.id, email: memberA.email, name: memberA.name });
    assertBillingError(await openPortalAction(orgA.slug), "FORBIDDEN");

    // Org without customer id -> friendly error.
    const orgC = await db.organization.create({ data: { name: `Org C ${RUN_SUFFIX}`, slug: mkSlug("org-c"), plan: "FREE", defaultCurrency: "GBP" } });
    cleanupOrgs.push(orgC.id);
    await db.membership.create({ data: { userId: ownerA.id, orgId: orgC.id, role: "OWNER" } });
    setSession({ id: ownerA.id, email: ownerA.email, name: ownerA.name });
    const resNoCustomer = await openPortalAction(orgC.slug);
    assertBillingError(resNoCustomer, "STRIPE_ERROR");
    if (!resNoCustomer.ok) {
      expect(resNoCustomer.message).toContain("No billing account yet");
    }
  });

  it("case 13: Stripe failure -> friendly STRIPE_ERROR, no stack/key, plan unchanged", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({ data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP" } });
    cleanupOrgs.push(org.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });

    setSession({ id: user.id, email: user.email, name: user.name });
    failStripe();

    const res = await startCheckoutAction(org.slug);
    assertBillingError(res, "STRIPE_ERROR");
    if (!res.ok) {
      expect((res.message ?? "")).not.toContain("stripe boom");
      expect((res.message ?? "")).not.toContain("sk_");
      expect((res.message ?? "")).not.toMatch(/at /); // no stack trace
    }

    // Plan unchanged.
    const refreshed = await db.organization.findUnique({ where: { id: org.id }, select: { plan: true } });
    expect(refreshed!.plan).toBe("FREE");
  });

  it("case 14: no action changes Organization.plan", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const user = await db.user.create({ data: { email: mkEmail("owner"), name: "Owner", passwordHash: hash } });
    cleanupUsers.push(user.id);
    const org = await db.organization.create({ data: { name: `Org ${RUN_SUFFIX}`, slug: mkSlug("org"), plan: "FREE", defaultCurrency: "GBP" } });
    const orgNoCustomer = await db.organization.create({ data: { name: `Org NoCust ${RUN_SUFFIX}`, slug: mkSlug("org-nocust"), plan: "FREE", defaultCurrency: "GBP" } });
    cleanupOrgs.push(org.id, orgNoCustomer.id);
    await db.membership.create({ data: { userId: user.id, orgId: org.id, role: "OWNER" } });
    await db.membership.create({ data: { userId: user.id, orgId: orgNoCustomer.id, role: "OWNER" } });

    setSession({ id: user.id, email: user.email, name: user.name });

    const planBefore = (await db.organization.findUnique({ where: { id: org.id }, select: { plan: true } }))!.plan;

    // startCheckoutAction (redirects) - plan unchanged.
    try {
      await startCheckoutAction(org.slug);
    } catch {}
    expect((await db.organization.findUnique({ where: { id: org.id }, select: { plan: true } }))!.plan).toBe(planBefore);

    // openPortalAction on an org without a customer -> friendly error, plan unchanged.
    const portalRes = await openPortalAction(orgNoCustomer.slug);
    assertBillingError(portalRes, "STRIPE_ERROR");
    expect((await db.organization.findUnique({ where: { id: orgNoCustomer.id }, select: { plan: true } }))!.plan).toBe("FREE");

    // startCheckoutAction failure - plan unchanged.
    failStripe();
    const checkoutRes = await startCheckoutAction(org.slug);
    expect(checkoutRes.ok).toBe(false);
    expect((await db.organization.findUnique({ where: { id: org.id }, select: { plan: true } }))!.plan).toBe(planBefore);

    // createInvoiceAction failure - plan unchanged.
    const client = await db.client.create({ data: { orgId: org.id, name: "Client", email: mkEmail("client") } });
    cleanupClients.push(client.id);
    for (let i = 1; i <= 5; i++) {
      await createInvoiceViaAction(org.slug, { id: user.id, email: user.email, name: user.name }, mkInvoiceForm(client.id));
    }
    const blocked = await createInvoiceViaAction(org.slug, { id: user.id, email: user.email, name: user.name }, mkInvoiceForm(client.id));
    expect(blocked?.error).toBe("LIMIT_REACHED");
    expect((await db.organization.findUnique({ where: { id: org.id }, select: { plan: true } }))!.plan).toBe(planBefore);
    const invs = await db.invoice.findMany({ where: { orgId: org.id } });
    cleanupInvoices.push(...invs.map((i) => i.id));
  });

  it("case 15: overview/usage numbers are tenant-scoped and match the counter", async () => {
    const bcrypt = await import("bcryptjs");
    const hash = await bcrypt.default.hash(PASSWORD, 12);
    const ownerA = await db.user.create({ data: { email: mkEmail("owner-a"), name: "Owner A", passwordHash: hash } });
    const ownerB = await db.user.create({ data: { email: mkEmail("owner-b"), name: "Owner B", passwordHash: hash } });
    cleanupUsers.push(ownerA.id, ownerB.id);
    const orgA = await db.organization.create({ data: { name: `Org A ${RUN_SUFFIX}`, slug: mkSlug("org-a"), plan: "FREE", defaultCurrency: "GBP" } });
    const orgB = await db.organization.create({ data: { name: `Org B ${RUN_SUFFIX}`, slug: mkSlug("org-b"), plan: "FREE", defaultCurrency: "GBP" } });
    cleanupOrgs.push(orgA.id, orgB.id);
    await db.membership.create({ data: { userId: ownerA.id, orgId: orgA.id, role: "OWNER" } });
    await db.membership.create({ data: { userId: ownerB.id, orgId: orgB.id, role: "OWNER" } });
    const clientA = await db.client.create({ data: { orgId: orgA.id, name: "Client A", email: mkEmail("client-a") } });
    const clientB = await db.client.create({ data: { orgId: orgB.id, name: "Client B", email: mkEmail("client-b") } });
    cleanupClients.push(clientA.id, clientB.id);

    setSession({ id: ownerA.id, email: ownerA.email, name: ownerA.name });
    for (let i = 1; i <= 3; i++) {
      await createInvoiceViaAction(orgA.slug, { id: ownerA.id, email: ownerA.email, name: ownerA.name }, mkInvoiceForm(clientA.id));
    }
    setSession({ id: ownerB.id, email: ownerB.email, name: ownerB.name });
    for (let i = 1; i <= 2; i++) {
      await createInvoiceViaAction(orgB.slug, { id: ownerB.id, email: ownerB.email, name: ownerB.name }, mkInvoiceForm(clientB.id));
    }

    const usageA = await getUsage({ orgId: orgA.id, plan: "FREE" });
    const usageB = await getUsage({ orgId: orgB.id, plan: "FREE" });
    expect(usageA.used).toBe(3);
    expect(usageB.used).toBe(2);

    const invsA = await db.invoice.findMany({ where: { orgId: orgA.id } });
    const invsB = await db.invoice.findMany({ where: { orgId: orgB.id } });
    cleanupInvoices.push(...invsA.map((i) => i.id), ...invsB.map((i) => i.id));
  });
});
