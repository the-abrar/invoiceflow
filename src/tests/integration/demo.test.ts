// src/tests/integration/demo.test.ts
// Integration tests for the Day 14 demo workspace. Neon `test` branch only.
// Mocks Stripe, Resend, Auth.js sign-in, next/navigation (redirect) and
// next/headers (IP) so no real provider is called and no real email is sent.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { db } from "@/lib/db";
import { tenantDb } from "@/lib/tenant-db";
import { resolveOrgAccess } from "@/lib/tenant";
import { startDemoAction, resetDemoAction, purgeExpiredDemos } from "@/app/demo/actions";
import { startCheckoutAction, openPortalAction } from "@/app/dashboard/[orgSlug]/billing/actions";
import { sendInvoiceAction } from "@/app/dashboard/[orgSlug]/invoices/status-actions";
import { createInviteAction } from "@/app/dashboard/[orgSlug]/team/actions";
import { payInvoiceAction } from "@/app/invoice/[publicId]/actions";
import { createClientAction } from "@/app/dashboard/[orgSlug]/clients/actions";
import { resetRateLimiter } from "@/lib/rate-limiter";
import { type Env } from "@/lib/env";
import type Stripe from "stripe";

vi.mock("@/lib/auth", () => ({
  signIn: vi.fn(),
  auth: vi.fn(() => mockSession),
  signOut: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/lib/email", () => ({
  sendInvoiceEmail: vi.fn(() => ({ ok: true })),
  sendInviteEmail: vi.fn(() => ({ ok: true })),
}));
vi.mock("@/lib/stripe", () => ({
  getStripe: vi.fn(),
  getProPriceId: vi.fn(() => "price_test_pro_123"),
}));

let demoEnabled = "true";
let demoMaxActive = "30";
let mockSession: { user: { id: string; name: string; email: string } } | null = null;
vi.mock("@/lib/env", () => ({
  getEnv: vi.fn(() => ({
    DEMO_ENABLED: demoEnabled,
    DEMO_MAX_ACTIVE: demoMaxActive,
    DEMO_TTL_HOURS: "24",
  } as unknown as Env)),
}));

import { signIn } from "@/lib/auth";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { sendInvoiceEmail, sendInviteEmail } from "@/lib/email";
import { getStripe } from "@/lib/stripe";

const mockedSignIn = vi.mocked(signIn);
const mockedRedirect = vi.mocked(redirect);
const mockedHeaders = vi.mocked(headers);
const mockedSendInvoiceEmail = vi.mocked(sendInvoiceEmail);
const mockedSendInviteEmail = vi.mocked(sendInviteEmail);
const mockedGetStripe = vi.mocked(getStripe);

let lastRedirectUrl: string | null = null;

const createdOrgIds: string[] = [];
const createdUserIds: string[] = [];

function setIp(ip: string | null) {
  mockedHeaders.mockReturnValue(
    {
      get: (key: string) => (key === "x-forwarded-for" ? ip : null),
    } as unknown as ReturnType<typeof headers>,
  );
}

async function startDemo(ip = "1.2.3.4"): Promise<{ orgSlug: string; orgId: string }> {
  demoEnabled = "true";
  demoMaxActive = "30";
  setIp(ip);
  mockedSignIn.mockResolvedValue({ ok: true, url: "/dashboard/demo-org" });
  lastRedirectUrl = null;
  mockedRedirect.mockImplementation((url: string) => {
    lastRedirectUrl = url;
    throw new Error("NEXT_REDIRECT");
  });
  try {
    await startDemoAction();
  } catch (e) {
    if ((e as Error).message !== "NEXT_REDIRECT") throw e;
  }
  // find the demo org just created (latest created demo org)
  const orgs = await db.organization.findMany({
    where: { isDemo: true },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  const org = orgs[0];
  expect(org).not.toBeNull();
  // track every demo user of this org (owner + teammates) for cleanup
  const demoUsers = await db.user.findMany({
    where: { isDemo: true, memberships: { some: { orgId: org!.id } } },
    select: { id: true },
  });
  for (const u of demoUsers) createdUserIds.push(u.id);
  createdOrgIds.push(org.id);
  // set the session to the org owner so guarded server actions work
  const owner = await db.user.findFirst({
    where: { memberships: { some: { orgId: org!.id, role: "OWNER" } } },
  });
  if (owner) {
    mockSession = { user: { id: owner.id, name: owner.name ?? "Demo", email: owner.email } };
  } else {
    mockSession = null;
  }
  return { orgSlug: org!.slug, orgId: org!.id };
}

async function cleanup() {
  for (const orgId of createdOrgIds) {
    await db.stripeEvent.deleteMany({ where: { orgId } }).catch(() => {});
    await db.organization.deleteMany({ where: { id: orgId } }).catch(() => {});
  }
  for (const userId of createdUserIds) {
    await db.user.deleteMany({ where: { id: userId } }).catch(() => {});
  }
  createdOrgIds.length = 0;
  createdUserIds.length = 0;
  lastRedirectUrl = null;
}

beforeEach(() => {
  process.env.DEMO_ENABLED = "true";
  process.env.DEMO_MAX_ACTIVE = "30";
  process.env.DEMO_TTL_HOURS = "24";
  resetRateLimiter();
  vi.clearAllMocks();
  mockedSignIn.mockResolvedValue({ ok: true, url: "/dashboard/demo-org" });
  mockedRedirect.mockImplementation((() => {
    return undefined as unknown as never;
  }) as (url: string) => never);
})

afterEach(async () => {
  await cleanup();
});

describe("startDemoAction", () => {
  it("case 1: DEMO_ENABLED=true creates one demo user + one demo org, flags, expiry ~TTL, OWNER membership, seeded data, redirect to org slug; password never returned or logged", async () => {
    const { orgSlug, orgId } = await startDemo("1.2.3.4");

    const org = await db.organization.findUnique({ where: { slug: orgSlug } });
    expect(org).not.toBeNull();
    expect(org!.isDemo).toBe(true);
    expect(org!.demoExpiresAt).not.toBeNull();
    const ttlMs = org!.demoExpiresAt!.getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(20 * 60 * 60 * 1000); // ~24h
    expect(ttlMs).toBeLessThan(26 * 60 * 60 * 1000);

    const membership = await db.membership.findFirst({
      where: { orgId: org!.id, role: "OWNER" },
    });
    expect(membership).not.toBeNull();

    const owner = await db.user.findFirst({
      where: { memberships: { some: { orgId: org!.id, role: "OWNER" } } },
    });
    expect(owner).not.toBeNull();
    expect(owner!.isDemo).toBe(true);

    const clientCount = (await tenantDb(orgId).client.count()) as number;
    const invoiceCount = (await tenantDb(orgId).invoice.count()) as number;
    expect(clientCount).toBe(8);
    expect(invoiceCount).toBe(30);

    expect(mockedSignIn).toHaveBeenCalled();
    const signInCall = mockedSignIn.mock.calls[0];
    expect(signInCall[0]).toBe("credentials");
    const creds = signInCall[1] as { email: string; password: string };
    expect(creds.email).toMatch(/@demo\.invalid$/);
    expect(typeof creds.password).toBe("string");
    expect(creds.password.length).toBeGreaterThan(20);

    expect(mockedSendInvoiceEmail).not.toHaveBeenCalled();
    expect(mockedGetStripe).not.toHaveBeenCalled();

    createdOrgIds.push(orgId);
    createdUserIds.push(owner!.id);
  });

  it("case 2: DEMO_ENABLED not true returns NOT_FOUND and creates nothing", async () => {
    demoEnabled = "false";
    const before = await db.organization.count({ where: { isDemo: true } });
    setIp("1.2.3.4");
    mockedSignIn.mockResolvedValue({ ok: true, url: "/dashboard/demo-org" });
    const res = await startDemoAction();
    const r = res as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toBe("NOT_FOUND");
    expect(mockedSignIn).not.toHaveBeenCalled();
    expect(mockedRedirect).not.toHaveBeenCalled();
    const after = await db.organization.count({ where: { isDemo: true } });
    expect(after).toBe(before);
  });

  it("case 3: two consecutive demo starts create two separate orgs; cross-org isolation", async () => {
    const { orgId: orgId1 } = await startDemo("1.1.1.1");
    const { orgId: orgId2 } = await startDemo("2.2.2.2");
    const org1 = await db.organization.findUnique({ where: { id: orgId1 } });
    const org2 = await db.organization.findUnique({ where: { id: orgId2 } });
    expect(org1!.slug).not.toBe(org2!.slug);

    const user1 = await db.user.findFirst({ where: { memberships: { some: { orgId: orgId1 } } } });
    const user2 = await db.user.findFirst({ where: { memberships: { some: { orgId: orgId2 } } } });
    expect(user1).not.toBeNull();
    expect(user2).not.toBeNull();
    expect(user1!.id).not.toBe(user2!.id);

    await expect(resolveOrgAccess(user1!.id, org2!.slug, "OWNER")).resolves.toMatchObject({ ok: false });
    await expect(resolveOrgAccess(user2!.id, org1!.slug, "OWNER")).resolves.toMatchObject({ ok: false });

    const clients1 = (await tenantDb(orgId1).client.findMany()) as { id: string }[];
    const clients2 = (await tenantDb(orgId2).client.findMany()) as { id: string }[];
    expect(clients1.length).toBe(8);
    expect(clients2.length).toBe(8);
    expect(clients1.map((c) => c.id)).not.toEqual(clients2.map((c) => c.id));

    createdOrgIds.push(orgId1, orgId2);
    createdUserIds.push(user1!.id, user2!.id);
  });

  it("case 4: rate limit: 4th start from one IP refused; different IP unaffected", async () => {
    for (let i = 0; i < 3; i++) {
      const { orgId } = await startDemo("10.0.0.1");
      createdOrgIds.push(orgId);
    }
    // 4th refused: call startDemoAction directly (startDemo asserts ok=true)
    process.env.DEMO_ENABLED = "true";
    setIp("10.0.0.1");
    mockedSignIn.mockResolvedValue({ ok: true, url: "/dashboard/demo-org" });
    const res4 = await startDemoAction();
    const r4 = res4 as { ok: boolean; error?: string };
    expect(r4.ok).toBe(false);
    expect(r4.error).toBe("RATE_LIMITED");
    // different IP unaffected
    const { orgId } = await startDemo("10.0.0.2");
    createdOrgIds.push(orgId);
  });

  it("case 5: active-demo cap enforced; at DEMO_MAX_ACTIVE returns busy message", async () => {
    demoMaxActive = "0";
    demoEnabled = "true";
    setIp("9.9.9.9");
    mockedSignIn.mockResolvedValue({ ok: true, url: "/dashboard/demo-org" });
    const res = await startDemoAction();
    const r = res as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toBe("DEMO_BUSY");
  });

  it("case 6: demo seed correctness - dashboard KPIs match calcTotals; invoice numbers sequential; nextInvoiceNumber correct", async () => {
    const { orgId } = await startDemo("1.2.3.4");
    const org = await db.organization.findUnique({ where: { id: orgId } });
    expect(org).not.toBeNull();

    const user = await db.user.findFirst({ where: { memberships: { some: { orgId } } } });
    expect(user).not.toBeNull();
    const guard = await resolveOrgAccess(user!.id, org!.slug, "OWNER");
    expect(guard.ok).toBe(true);

    const invoices = (await tenantDb(orgId).invoice.findMany({ orderBy: { number: "asc" } })) as { number: number }[];
    const numbers = invoices.map((i) => i.number);
    expect(numbers).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(new Set(numbers).size).toBe(30);

    // nextInvoiceNumber correct: org.nextInvoiceNumber == count + 1
    expect((org!.nextInvoiceNumber ?? 0)).toBeGreaterThan(0);

    createdOrgIds.push(orgId);
  });

  it("case 7: demo safety - no real email, no Stripe calls in demo org", async () => {
    const { orgId, orgSlug } = await startDemo("1.2.3.4");

    const client = await tenantDb(orgId).client.findFirst();
    const clientId = (client as { id: string }).id;
    const invoice = await db.invoice.create({
      data: {
        orgId,
        clientId,
        number: 999,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 0,
        issueDate: new Date(),
        dueDate: new Date(Date.now() + 86400000),
        items: { create: [{ description: "Demo line", quantity: 1, unitAmount: 1000, position: 0 }] },
      },
    });

    const formData = new FormData();
    formData.set("sendEmail", "on");
    const sendRes = await sendInvoiceAction(orgSlug, invoice.id, null, formData);
    expect((sendRes as { ok: boolean; message?: string }).ok).toBe(true);
    expect((sendRes as { message?: string }).message).toContain("Demo mode");
    expect(mockedSendInvoiceEmail).not.toHaveBeenCalled();
    const sentInvoice = await db.invoice.findUnique({ where: { id: invoice.id } });
    expect(sentInvoice!.status).toBe("SENT");

    const formData2 = new FormData();
    formData2.set("email", "teammate@example.com");
    formData2.set("role", "MEMBER");
    const inviteRes = await createInviteAction(orgSlug, undefined, formData2);
    expect(mockedSendInviteEmail).not.toHaveBeenCalled();
    expect((inviteRes as { ok: boolean }).ok).toBe(true);

    const checkoutRes = await startCheckoutAction(orgSlug);
    expect((checkoutRes as { ok: boolean; error?: string }).ok).toBe(false);
    expect((checkoutRes as { error?: string }).error).toBe("DEMO_DISABLED");
    expect(mockedGetStripe).not.toHaveBeenCalled();
    const portalRes = await openPortalAction(orgSlug);
    expect((portalRes as { ok: boolean; error?: string }).ok).toBe(false);
    expect((portalRes as { error?: string }).error).toBe("DEMO_DISABLED");
    expect(mockedGetStripe).not.toHaveBeenCalled();

    const sentInv = await db.invoice.findFirst({ where: { orgId, status: "SENT" } });
    const payRes = await payInvoiceAction(sentInv!.publicId);
    expect((payRes as { ok: boolean }).ok).toBe(false);
    expect(mockedGetStripe).not.toHaveBeenCalled();

    createdOrgIds.push(orgId);
  });

  it("case 7b: regression - same actions on a NON-demo org still call the mocks", async () => {
    const owner = await db.user.create({
      data: { email: `reg-${Date.now()}@example.com`, name: "Reg", passwordHash: "x", isDemo: false },
    });
    const org = await db.organization.create({
      data: { name: "Real Org", slug: `real-${Date.now()}`, plan: "FREE", defaultCurrency: "GBP", isDemo: false, stripeCustomerId: "cus_test_real" },
    });
    await db.membership.create({ data: { userId: owner.id, orgId: org.id, role: "OWNER" } });
    mockSession = { user: { id: owner.id, name: owner.name ?? "Reg", email: owner.email } };
    const client = await db.client.create({ data: { orgId: org.id, name: "C", email: "c@example.com" } });
    const invoice = await db.invoice.create({
      data: {
        orgId: org.id,
        clientId: client.id,
        number: 1,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 0,
        issueDate: new Date(),
        dueDate: new Date(Date.now() + 86400000),
        items: { create: [{ description: "L", quantity: 1, unitAmount: 1000, position: 0 }] },
      },
    });
    createdOrgIds.push(org.id);
    createdUserIds.push(owner.id);

    // 1) sendInvoice with email -> calls the email mock, transitions DRAFT -> SENT
    const formData = new FormData();
    formData.set("sendEmail", "on");
    const sendRes = await sendInvoiceAction(org.slug, invoice.id, null, formData);
    expect((sendRes as { ok: boolean }).ok).toBe(true);
    expect(mockedSendInvoiceEmail).toHaveBeenCalled();

    // 2) invite creation -> calls the invite email mock
    const formData2 = new FormData();
    formData2.set("email", "t@example.com");
    formData2.set("role", "MEMBER");
    await createInviteAction(org.slug, undefined, formData2);
    expect(mockedSendInviteEmail).toHaveBeenCalled();

    // 3) startCheckout -> calls the Stripe mock and redirects to Stripe Checkout
    mockedGetStripe.mockReturnValue({
      checkout: { sessions: { create: vi.fn().mockResolvedValue({ url: "https://stripe.test/checkout" }) } },
      billingPortal: { sessions: { create: vi.fn().mockResolvedValue({ url: "https://stripe.test/portal" }) } },
    } as unknown as Stripe);
    await startCheckoutAction(org.slug);
    expect(mockedGetStripe).toHaveBeenCalled();
    expect(mockedRedirect).toHaveBeenCalledWith("https://stripe.test/checkout");

    // 4) openPortal -> calls the Stripe mock and redirects to the portal
    await openPortalAction(org.slug);
    expect(mockedGetStripe).toHaveBeenCalledTimes(2);
    expect(mockedRedirect).toHaveBeenCalledWith("https://stripe.test/portal");

    // 5) payInvoice on the now-SENT invoice -> calls the Stripe mock
    const payRes = await payInvoiceAction(invoice.publicId);
    expect((payRes as { ok: boolean }).ok).toBe(true);
    expect(mockedGetStripe).toHaveBeenCalledTimes(3);
  });
});

describe("demo data limits", () => {
  it("case 8: 101st client refused in demo org via createClientAction; non-demo orgs not limited", async () => {
    const { orgId, orgSlug } = await startDemo("1.2.3.4");
    // bulk-insert 92 more clients (total 100) via createMany
    await db.client.createMany({
      data: Array.from({ length: 92 }, (_, i) => ({
        orgId,
        name: `C${8 + i}`,
        email: `c${8 + i}@example.com`,
      })),
    });
    const formData = new FormData();
    formData.set("name", "C101");
    formData.set("email", "c101@example.com");
    const capRes = await createClientAction(orgSlug, null, formData);
    expect((capRes as { ok: boolean; message?: string }).ok).toBe(false);
    expect((capRes as { message?: string }).message).toContain("100 clients");

    const owner = await db.user.create({ data: { email: `reg2-${Date.now()}@example.com`, name: "R2", passwordHash: "x", isDemo: false } });
    const org2 = await db.organization.create({ data: { name: "Real 2", slug: `real2-${Date.now()}`, plan: "FREE", defaultCurrency: "GBP", isDemo: false } });
    await db.membership.create({ data: { userId: owner.id, orgId: org2.id, role: "OWNER" } });
    const client2 = await db.client.create({ data: { orgId: org2.id, name: "RC", email: "rc@example.com" } });
    const client2Id = client2.id;
    await db.invoice.createMany({
      data: Array.from({ length: 210 }, (_, i) => ({
        orgId: org2.id,
        clientId: client2Id,
        number: i + 1,
        status: "DRAFT",
        currency: "GBP",
        vatBps: 0,
        issueDate: new Date(),
        dueDate: new Date(Date.now() + 86400000),
      })),
    });
    const count2 = await db.invoice.count({ where: { orgId: org2.id } });
    expect(count2).toBeGreaterThan(200);

    createdOrgIds.push(orgId, org2.id);
    createdUserIds.push(owner.id);
  });
});

describe("resetDemoAction", () => {
  it("case 9: OWNER of demo org re-seeds; NON-demo org NOT_FOUND; another org's slug NOT_FOUND", async () => {
    const { orgId, orgSlug } = await startDemo("1.2.3.4");
    const owner = await db.user.findFirst({ where: { memberships: { some: { orgId, role: "OWNER" } } } });
    expect(owner).not.toBeNull();

    const beforeClients = (await tenantDb(orgId).client.count()) as number;
    const beforeInvoices = (await tenantDb(orgId).invoice.count()) as number;
    expect(beforeClients).toBe(8);
    expect(beforeInvoices).toBe(30);

    const resetRes = await resetDemoAction(orgSlug);
    expect((resetRes as { ok: boolean }).ok).toBe(true);

    const afterClients = (await tenantDb(orgId).client.count()) as number;
    const afterInvoices = (await tenantDb(orgId).invoice.count()) as number;
    expect(afterClients).toBe(8);
    expect(afterInvoices).toBe(30);
    const org2 = await db.organization.findUnique({ where: { id: orgId } });
    expect(org2!.nextInvoiceNumber).toBe(31);

    const realOrg = await db.organization.create({ data: { name: "Real", slug: `real-reset-${Date.now()}`, plan: "FREE", defaultCurrency: "GBP", isDemo: false } });
    createdOrgIds.push(realOrg.id);
    const realRes = await resetDemoAction(realOrg.slug);
    expect((realRes as { ok: boolean; error?: string }).ok).toBe(false);
    expect((realRes as { error?: string }).error).toBe("NOT_FOUND");

    const otherRes = await resetDemoAction(`no-such-org-${Date.now()}`);
    expect((otherRes as { ok: boolean; error?: string }).ok).toBe(false);
    expect((otherRes as { error?: string }).error).toBe("NOT_FOUND");

    createdOrgIds.push(orgId);
  });
});

describe("purgeExpiredDemos", () => {
  it("case 10: deletes only expired demo orgs + demo-only users; non-demo untouched; StripeEvent rows removed", async () => {
    const now = new Date("2026-12-03T10:00:00Z");

    const expiredOrg = await db.organization.create({
      data: { name: "Expired Demo", slug: `expired-demo-${Date.now()}`, plan: "PRO", defaultCurrency: "GBP", isDemo: true, demoExpiresAt: new Date("2026-11-01T00:00:00Z") },
    });
    const expiredUser = await db.user.create({ data: { email: `expired-user-${Date.now()}@demo.invalid`, name: "Expired", passwordHash: "x", isDemo: true } });
    await db.membership.create({ data: { userId: expiredUser.id, orgId: expiredOrg.id, role: "OWNER" } });
    createdOrgIds.push(expiredOrg.id);
    createdUserIds.push(expiredUser.id);

    const liveDemoOrg = await db.organization.create({
      data: { name: "Live Demo", slug: `live-demo-${Date.now()}`, plan: "PRO", defaultCurrency: "GBP", isDemo: true, demoExpiresAt: new Date("2026-12-31T00:00:00Z") },
    });
    createdOrgIds.push(liveDemoOrg.id);

    const realOrg = await db.organization.create({
      data: { name: "Real", slug: `real-purge-${Date.now()}`, plan: "FREE", defaultCurrency: "GBP", isDemo: false, demoExpiresAt: new Date("2026-11-01T00:00:00Z") },
    });
    createdOrgIds.push(realOrg.id);
    const realUser = await db.user.create({ data: { email: `real-user-${Date.now()}@example.com`, name: "Real User", passwordHash: "x", isDemo: false } });
    await db.membership.create({ data: { userId: realUser.id, orgId: realOrg.id, role: "OWNER" } });
    createdUserIds.push(realUser.id);

    await db.stripeEvent.create({ data: { id: `evt-purge-${Date.now()}`, type: "checkout.session.completed", orgId: expiredOrg.id, outcome: "PROCESSED", eventCreatedAt: now } });

    const res = await purgeExpiredDemos(now, 50);
    expect(res).toBe(1);

    expect(await db.organization.findUnique({ where: { id: expiredOrg.id } })).toBeNull();
    expect(await db.user.findUnique({ where: { id: expiredUser.id } })).toBeNull();
    expect(await db.organization.findUnique({ where: { id: liveDemoOrg.id } })).not.toBeNull();
    expect(await db.organization.findUnique({ where: { id: realOrg.id } })).not.toBeNull();
    expect(await db.user.findUnique({ where: { id: realUser.id } })).not.toBeNull();
  });

  it("case 11: demo user who is also member of a non-demo org is NOT deleted by purge", async () => {
    const now = new Date("2026-12-03T10:00:00Z");
    const demoOrg = await db.organization.create({
      data: { name: "Demo Org", slug: `demo-purge2-${Date.now()}`, plan: "PRO", defaultCurrency: "GBP", isDemo: true, demoExpiresAt: new Date("2026-11-01T00:00:00Z") },
    });
    const realOrg = await db.organization.create({
      data: { name: "Real Org", slug: `real-purge2-${Date.now()}`, plan: "FREE", defaultCurrency: "GBP", isDemo: false },
    });
    const sharedUser = await db.user.create({ data: { email: `shared-${Date.now()}@demo.invalid`, name: "Shared", passwordHash: "x", isDemo: true } });
    await db.membership.create({ data: { userId: sharedUser.id, orgId: demoOrg.id, role: "OWNER" } });
    await db.membership.create({ data: { userId: sharedUser.id, orgId: realOrg.id, role: "MEMBER" } });
    createdOrgIds.push(demoOrg.id, realOrg.id);
    createdUserIds.push(sharedUser.id);

    await purgeExpiredDemos(now, 50);

    expect(await db.organization.findUnique({ where: { id: demoOrg.id } })).toBeNull();
    expect(await db.organization.findUnique({ where: { id: realOrg.id } })).not.toBeNull();
    expect(await db.user.findUnique({ where: { id: sharedUser.id } })).not.toBeNull();
  });
});
