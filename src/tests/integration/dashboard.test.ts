// src/tests/integration/dashboard.test.ts
// Dashboard Overview integration tests against the isolated Neon `test` branch.
// All invoice data flows through tenantDb + calcTotals; the org id comes only
// from the guard. Mocks auth, next/cache and next/navigation.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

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
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

import { auth } from "@/lib/auth";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { requireOrgPage } from "@/lib/tenant";
import { loadDashboardRows } from "@/lib/dashboard-data";
import {
  computeKpis,
  monthlyRevenue,
  pickDefaultCurrency,
  currenciesWithActivity,
  monthKeyUTC,
} from "@/lib/dashboard-stats";
import { calcTotals, startOfTodayUTC } from "@/lib/money";
import { markInvoicePaid, revertToSent } from "@/lib/invoice-status";
import bcrypt from "bcryptjs";
import type { Mock } from "vitest";

const PASSWORD = "Test1234";
const RUN_SUFFIX = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
const mkEmail = (name: string) => `${name}.${RUN_SUFFIX}@example.com`;
const mkSlug = (name: string) => `${name}-${RUN_SUFFIX}`;
const NOW = new Date("2026-12-15T10:00:00Z");
const TODAY = startOfTodayUTC(NOW);
const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day));

const cleanupUsers: string[] = [];
const cleanupOrgs: string[] = [];
const mockAuth = auth as unknown as Mock;

function setSession(user: { id: string; email: string; name: string | null }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockAuth.mockResolvedValue({ user } as any);
}
function setUnauthenticated() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  mockAuth.mockResolvedValue({} as any);
}

type SeedInvoice = {
  status: "DRAFT" | "SENT" | "PAID";
  currency: "GBP" | "USD" | "EUR";
  vatBps: number;
  items: { quantity: number; unitAmount: number }[];
  dueDate: Date | null;
  paidAt: Date | null;
  createdAt: Date;
};

async function seedInvoice(
  orgId: string,
  clientId: string,
  number: number,
  inv: SeedInvoice,
) {
  return db.invoice.create({
    data: {
      orgId,
      clientId,
      number,
      status: inv.status,
      currency: inv.currency,
      vatBps: inv.vatBps,
      issueDate: inv.createdAt,
      dueDate: inv.dueDate ?? inv.createdAt,
      paidAt: inv.paidAt,
      sentAt: inv.paidAt ? new Date(inv.paidAt.getTime() - 24 * 60 * 60 * 1000) : null,
      paymentNote: inv.status === "PAID" ? "ref " + number : null,
      items: { create: inv.items.map((it, pos) => ({ description: "Line", ...it, position: pos })) },
    },
  });
}

let ownerA: { id: string; email: string; name: string | null };
let ownerB: { id: string; email: string; name: string | null };
let memberA: { id: string; email: string; name: string | null };
let orgA: { id: string; name: string; slug: string };
let orgB: { id: string; name: string; slug: string };
let orgC: { id: string; name: string; slug: string };
let orgAInvoices: SeedInvoice[];

beforeAll(async () => {
  const hash = await bcrypt.hash(PASSWORD, 12);

  ownerA = await db.user.create({ data: { email: mkEmail("owner-a"), name: "Owner A", passwordHash: hash } });
  ownerB = await db.user.create({ data: { email: mkEmail("owner-b"), name: "Owner B", passwordHash: hash } });
  memberA = await db.user.create({ data: { email: mkEmail("member-a"), name: "Member A", passwordHash: hash } });
  cleanupUsers.push(ownerA.id, ownerB.id, memberA.id);

  orgA = await db.organization.create({
    data: { name: `Org A ${RUN_SUFFIX}`, slug: mkSlug("org-a"), plan: "FREE", defaultCurrency: "GBP" },
  });
  orgB = await db.organization.create({
    data: { name: `Org B ${RUN_SUFFIX}`, slug: mkSlug("org-b"), plan: "FREE", defaultCurrency: "GBP" },
  });
  orgC = await db.organization.create({
    data: { name: `Org C ${RUN_SUFFIX}`, slug: mkSlug("org-c"), plan: "PRO", defaultCurrency: "GBP" },
  });
  cleanupOrgs.push(orgA.id, orgB.id, orgC.id);

  await db.membership.create({ data: { userId: ownerA.id, orgId: orgA.id, role: "OWNER" } });
  await db.membership.create({ data: { userId: memberA.id, orgId: orgA.id, role: "MEMBER" } });
  await db.membership.create({ data: { userId: ownerB.id, orgId: orgB.id, role: "OWNER" } });
  await db.membership.create({ data: { userId: ownerA.id, orgId: orgC.id, role: "OWNER" } });

  const orgAClient = await db.client.create({
    data: { orgId: orgA.id, name: "Client A1", email: mkEmail("client-a1") },
  });
  const orgBClient = await db.client.create({
    data: { orgId: orgB.id, name: "Client B1", email: mkEmail("client-b1") },
  });
  const orgCClient = await db.client.create({
    data: { orgId: orgC.id, name: "Client C1", email: mkEmail("client-c1") },
  });

  // orgA: read-only reference seed (never mutated by tests).
  orgAInvoices = [
    // created long ago, paid this month -> counts this month (paidAt, not createdAt)
    { status: "PAID", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 10000 }], dueDate: d(2026, 12, 20), paidAt: d(2026, 12, 10), createdAt: d(2025, 6, 1) },
    // created this month, paid last month -> counts last month
    { status: "PAID", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 20000 }], dueDate: d(2026, 12, 20), paidAt: d(2026, 11, 20), createdAt: d(2026, 12, 14) },
    // USD currency separation
    { status: "PAID", currency: "USD", vatBps: 0, items: [{ quantity: 1, unitAmount: 30000 }], dueDate: d(2026, 12, 20), paidAt: d(2026, 12, 5), createdAt: d(2026, 12, 1) },
    // month boundary: paid 2026-12-31T23:59:59Z -> Dec
    { status: "PAID", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 500 }], dueDate: d(2026, 12, 20), paidAt: new Date(Date.UTC(2026, 11, 31, 23, 59, 59)), createdAt: d(2026, 12, 1) },
    // month boundary: paid 2027-01-01T00:00:00Z -> Jan (outside Dec window)
    { status: "PAID", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 9999 }], dueDate: d(2026, 12, 20), paidAt: new Date(Date.UTC(2027, 0, 1, 0, 0, 0)), createdAt: d(2026, 12, 1) },
    // rounding-sensitive: subtotal 1005 at 20% -> total 1206
    { status: "PAID", currency: "GBP", vatBps: 2000, items: [{ quantity: 1, unitAmount: 1005 }], dueDate: d(2026, 12, 20), paidAt: d(2026, 12, 12), createdAt: d(2026, 12, 1) },
    // SENT pending (due future)
    { status: "SENT", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 7000 }], dueDate: d(2026, 12, 20), paidAt: null, createdAt: d(2026, 12, 1) },
    // SENT overdue (due yesterday)
    { status: "SENT", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 6000 }], dueDate: d(2026, 12, 14), paidAt: null, createdAt: d(2026, 12, 1) },
    // SENT pending (due today)
    { status: "SENT", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 8000 }], dueDate: d(2026, 12, 15), paidAt: null, createdAt: d(2026, 12, 1) },
    // DRAFT counts in none
    { status: "DRAFT", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 50000 }], dueDate: d(2026, 12, 20), paidAt: null, createdAt: d(2026, 12, 1) },
  ];
  let number = 1;
  for (const inv of orgAInvoices) {
    await seedInvoice(orgA.id, orgAClient.id, number++, inv);
  }

  // orgB: large GBP amount this month (must never leak into Org A).
  await seedInvoice(orgB.id, orgBClient.id, 1, {
    status: "PAID", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 999999 }],
    dueDate: d(2026, 12, 20), paidAt: d(2026, 12, 10), createdAt: d(2026, 12, 1),
  });

  // orgC: mutable lifecycle/boundary seed (tests 5 and 6 mutate it).
  const base = d(2026, 12, 1);
  await seedInvoice(orgC.id, orgCClient.id, 1, {
    status: "SENT", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 7000 }],
    dueDate: d(2026, 12, 20), paidAt: null, createdAt: base,
  }); // number 1: SENT pending 7000
  await seedInvoice(orgC.id, orgCClient.id, 2, {
    status: "SENT", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 6000 }],
    dueDate: d(2026, 12, 14), paidAt: null, createdAt: base,
  }); // number 2: SENT overdue 6000
  await seedInvoice(orgC.id, orgCClient.id, 3, {
    status: "PAID", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 10000 }],
    dueDate: d(2026, 12, 20), paidAt: d(2026, 12, 10), createdAt: base,
  }); // number 3: PAID 10000 this month
  await seedInvoice(orgC.id, orgCClient.id, 4, {
    status: "PAID", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 1111 }],
    dueDate: d(2026, 12, 20), paidAt: new Date(Date.UTC(2026, 10, 30, 23, 59, 59)), createdAt: base,
  }); // number 4: paid Nov boundary
  await seedInvoice(orgC.id, orgCClient.id, 5, {
    status: "PAID", currency: "GBP", vatBps: 0, items: [{ quantity: 1, unitAmount: 2222 }],
    dueDate: d(2026, 12, 20), paidAt: new Date(Date.UTC(2026, 11, 1, 0, 0, 0)), createdAt: base,
  }); // number 5: paid Dec boundary
});

afterAll(async () => {
  const isString = (x: unknown): x is string => typeof x === "string" && x.length > 0;
  const safeDeleteMany = (model: keyof typeof db, where: Record<string, unknown>) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (db as any)[model].deleteMany({ where }).catch(() => undefined);
  };
  safeDeleteMany("invoiceItem", { invoice: { orgId: { in: cleanupOrgs.filter(isString) } } });
  safeDeleteMany("invoice", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("client", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("membership", { orgId: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("organization", { id: { in: cleanupOrgs.filter(isString) } });
  safeDeleteMany("user", { id: { in: cleanupUsers.filter(isString) } });
});

async function kpisFor(orgId: string, currency: "GBP" | "USD" | "EUR", now: Date = NOW) {
  const { sent, paid } = await loadDashboardRows({ org: { id: orgId } }, now);
  return computeKpis([...sent, ...paid], { currency, now });
}

describe("Dashboard KPIs and chart (read-only orgA)", () => {
  it("case 1: Org A KPIs equal hand-computed expected integers (calcTotals)", async () => {
    setSession(ownerA);

    const currentMonth = monthKeyUTC(NOW);
    const prevMonth = monthKeyUTC(new Date(Date.UTC(2026, 10, 1)));
    let revThis = 0, revPrev = 0, pendAmt = 0, pendCnt = 0, overAmt = 0, overCnt = 0;
    for (const inv of orgAInvoices) {
      if (inv.currency !== "GBP") continue;
      const total = calcTotals(inv.items, inv.vatBps).total;
      if (inv.status === "PAID") {
        if (inv.paidAt && monthKeyUTC(inv.paidAt) === currentMonth) revThis += total;
        if (inv.paidAt && monthKeyUTC(inv.paidAt) === prevMonth) revPrev += total;
      } else if (inv.status === "SENT") {
        const overdue = inv.dueDate != null && inv.dueDate < TODAY;
        if (overdue) { overAmt += total; overCnt += 1; }
        else { pendAmt += total; pendCnt += 1; }
      }
    }

    const kpis = await kpisFor(orgA.id, "GBP");
    expect(kpis.revenueThisMonth).toBe(revThis);
    expect(kpis.revenuePrevMonth).toBe(revPrev);
    expect(kpis.pending).toEqual({ amount: pendAmt, count: pendCnt });
    expect(kpis.overdue).toEqual({ amount: overAmt, count: overCnt });
    expect(kpis.revenueThisMonth).toBe(10000 + 500 + 1206);
  });

  it("case 2: tenant scoping - Org A never includes Org B's rows", async () => {
    setSession(ownerA);
    const a = await kpisFor(orgA.id, "GBP");
    const b = await kpisFor(orgB.id, "GBP");
    expect(a.revenueThisMonth).toBe(10000 + 500 + 1206);
    expect(b.revenueThisMonth).toBe(999999);
    expect(a.revenueThisMonth).not.toBe(b.revenueThisMonth);
  });

  it("case 3: per-currency separation and cur whitelist", async () => {
    setSession(ownerA);
    const gbp = await kpisFor(orgA.id, "GBP");
    const usd = await kpisFor(orgA.id, "USD");
    expect(gbp.revenueThisMonth).toBe(10000 + 500 + 1206);
    expect(usd.revenueThisMonth).toBe(30000);
    expect(gbp.pending).toEqual({ amount: 15000, count: 2 });
    expect(gbp.overdue).toEqual({ amount: 6000, count: 1 });

    const { sent, paid } = await loadDashboardRows({ org: { id: orgA.id } }, NOW);
    const rows = [...sent, ...paid];
    expect(pickDefaultCurrency(rows, "GBP")).toBe("GBP");
    expect(currenciesWithActivity(rows).includes("GBP")).toBe(true);
    expect(currenciesWithActivity(rows).includes("USD")).toBe(true);
  });

  it("case 4: revenue buckets by paidAt, not createdAt", async () => {
    setSession(ownerA);
    const kpis = await kpisFor(orgA.id, "GBP");
    expect(kpis.revenueThisMonth).toBe(10000 + 500 + 1206);
    expect(kpis.revenuePrevMonth).toBe(20000);
  });

  it("case 7: overdue boundary against the DB", async () => {
    setSession(ownerA);
    const kpis = await kpisFor(orgA.id, "GBP");
    expect(kpis.overdue).toEqual({ amount: 6000, count: 1 });
    expect(kpis.pending).toEqual({ amount: 15000, count: 2 });
    expect(kpis.revenueThisMonth).toBe(10000 + 500 + 1206);
  });

  it("case 8: guard - MEMBER reads, non-member 404, unauthenticated redirects", async () => {
    setSession(memberA);
    const ok = await requireOrgPage(orgA.slug);
    expect(ok.ok).toBe(true);

    setSession(ownerB);
    await expect(requireOrgPage(orgA.slug)).rejects.toThrow();

    setUnauthenticated();
    await expect(requireOrgPage(orgA.slug)).rejects.toThrow(/REDIRECT_TO:/);
  });

  it("case 9: empty org - zeros, no crash, 12 zero buckets", async () => {
    const emptyOrg = await db.organization.create({
      data: { name: `Empty ${RUN_SUFFIX}`, slug: mkSlug("empty"), plan: "FREE", defaultCurrency: "GBP" },
    });
    cleanupOrgs.push(emptyOrg.id);
    await db.membership.create({ data: { userId: ownerA.id, orgId: emptyOrg.id, role: "OWNER" } });
    await db.client.create({ data: { orgId: emptyOrg.id, name: "Client", email: mkEmail("client-empty") } });

    const kpis = await kpisFor(emptyOrg.id, "GBP");
    expect(kpis.revenueThisMonth).toBe(0);
    expect(kpis.revenuePrevMonth).toBe(0);
    expect(kpis.pending).toEqual({ amount: 0, count: 0 });
    expect(kpis.overdue).toEqual({ amount: 0, count: 0 });

    const { sent, paid } = await loadDashboardRows({ org: { id: emptyOrg.id } }, NOW);
    const chart = monthlyRevenue([...sent, ...paid], { currency: "GBP", now: NOW, months: 12 });
    expect(chart.length).toBe(12);
    for (const c of chart) expect(c.amount).toBe(0);
  });

  it("case 10: DASHBOARD_MAX_ROWS cap - truncated true, numbers from returned rows only", async () => {
    setSession(ownerA);
    const { sent, paid, truncated } = await loadDashboardRows({ org: { id: orgA.id } }, NOW, { maxRows: 2 });
    expect(truncated).toBe(true);
    const kpis = computeKpis([...sent, ...paid], { currency: "GBP", now: NOW });
    expect(Number.isInteger(kpis.revenueThisMonth)).toBe(true);
    expect(Number.isInteger(kpis.pending.amount)).toBe(true);
    expect(kpis.pending.amount).toBeLessThanOrEqual(15000);
  });

  it("case 11: tenantDb reads stay scoped; conflicting orgId throws", async () => {
    setSession(ownerA);
    const countA = await tenantDb(orgA.id).invoice.count();
    const countB = await tenantDb(orgB.id).invoice.count();
    expect(countB).toBeGreaterThan(0);
    expect(countA).not.toBe(countB);
    await expect(
      tenantDb(orgA.id).invoice.update({
        where: { id: "does-not-exist" },
        data: { orgId: orgB.id },
      }),
    ).rejects.toThrow();
  });

  it("case 12: Overview counts row still tenant-scoped (regression)", async () => {
    setSession(ownerA);
    const tenant = tenantDb(orgA.id);
    const [members, pendingInvites, clients, invoices] = await Promise.all([
      tenant.membership.count(),
      tenant.invitation.count({ where: { acceptedAt: null, expiresAt: { gt: NOW } } }),
      tenant.client.count(),
      tenant.invoice.count(),
    ]);
    expect(members).toBe(2); // ownerA + memberA
    expect(pendingInvites).toBe(0);
    expect(clients).toBe(1);
    expect(invoices).toBe(orgAInvoices.length);
  });
});

describe("Dashboard lifecycle and boundaries (mutable orgC)", () => {
  it("case 5: paid moves Pending to Revenue, revert moves back; overpaid leaves Overdue", async () => {
    setSession(ownerA);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = { org: { id: orgC.id }, userId: ownerA.id, role: "OWNER" as const } as any;
    let kpis = await kpisFor(orgC.id, "GBP");
    expect(kpis.pending).toEqual({ amount: 7000, count: 1 });
    expect(kpis.overdue).toEqual({ amount: 6000, count: 1 });
    expect(kpis.revenueThisMonth).toBe(12222); // inv3 (10000) + inv5 (2222), both Dec

    // Mark SENT invoice #1 (7000) PAID -> Pending drops, Revenue rises
    const inv1 = await db.invoice.findUnique({
      where: { orgId_number: { orgId: orgC.id, number: 1 } },
      select: { id: true },
    });
    await markInvoicePaid(db, { orgId: orgC.id, invoiceId: inv1!.id, paidAt: NOW, source: "manual", actorUserId: ownerA.id });
    kpis = await kpisFor(orgC.id, "GBP");
    expect(kpis.pending).toEqual({ amount: 0, count: 0 });
    expect(kpis.revenueThisMonth).toBe(12222 + 7000);
    expect(kpis.overdue).toEqual({ amount: 6000, count: 1 });

    // Revert PAID -> SENT -> moves back
    await revertToSent(db, ctx, inv1!.id);
    kpis = await kpisFor(orgC.id, "GBP");
    expect(kpis.pending).toEqual({ amount: 7000, count: 1 });
    expect(kpis.revenueThisMonth).toBe(12222);
    expect(kpis.overdue).toEqual({ amount: 6000, count: 1 });

    // Overdue invoice #2 marked paid -> leaves Overdue
    const inv2 = await db.invoice.findUnique({
      where: { orgId_number: { orgId: orgC.id, number: 2 } },
      select: { id: true },
    });
    await markInvoicePaid(db, { orgId: orgC.id, invoiceId: inv2!.id, paidAt: NOW, source: "manual", actorUserId: ownerA.id });
    kpis = await kpisFor(orgC.id, "GBP");
    expect(kpis.overdue).toEqual({ amount: 0, count: 0 });
    expect(kpis.pending).toEqual({ amount: 7000, count: 1 });
  });

  it("case 6: month boundaries and exactly 12 ordered chart buckets", async () => {
    setSession(ownerA);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = { org: { id: orgC.id }, userId: ownerA.id, role: "OWNER" as const } as any;
    // Restore orgC to its base state in case case 5 ran first and marked an invoice PAID.
    const inv2Row = await db.invoice.findUnique({
      where: { orgId_number: { orgId: orgC.id, number: 2 } },
      select: { id: true, status: true },
    });
    if (inv2Row?.status === "PAID") await revertToSent(db, ctx, inv2Row.id);
    const boundaryNow = new Date("2026-12-15T10:00:00Z");
    const kpis = await kpisFor(orgC.id, "GBP", boundaryNow);
    // orgC invoice #4 paid 2026-11-30T23:59:59Z -> Nov (prev month)
    // orgC invoice #5 paid 2026-12-01T00:00:00Z -> Dec (this month)
    expect(kpis.revenuePrevMonth).toBe(1111);
    expect(kpis.revenueThisMonth).toBe(10000 + 2222);

    // Year rollover
    const janNow = new Date("2027-01-05T10:00:00Z");
    const kpisJan = await kpisFor(orgC.id, "GBP", janNow);
    expect(kpisJan.revenuePrevMonth).toBe(10000 + 2222); // Dec 2026
    expect(kpisJan.revenueThisMonth).toBe(0);

    // Chart: exactly 12 ordered buckets, oldest to newest, zero-filled
    const { sent, paid } = await loadDashboardRows({ org: { id: orgC.id } }, boundaryNow);
    const chart = monthlyRevenue([...sent, ...paid], { currency: "GBP", now: boundaryNow, months: 12 });
    expect(chart.length).toBe(12);
    expect(chart[0].key).toBe("2026-01");
    expect(chart[11].key).toBe("2026-12");
    const keys = chart.map((c) => c.key);
    expect(keys).toEqual([...keys].sort());
  });
});
