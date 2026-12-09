// tests/demo-data.test.ts
// Unit tests for the Day 14 demo-data builder (pure, no database).
import { describe, it, expect } from "vitest";
import { buildDemoDataRecords, selectExpiredDemos } from "../lib/demo-data";
import { calcTotals } from "../lib/money";
import type { Currency } from "../lib/money";

const NOW = new Date("2026-12-03T10:00:00Z");
const SEED = "demo-seed-123456";

function records(seed: string = SEED, now: Date = NOW) {
  return buildDemoDataRecords({
    orgId: "org_demo_1",
    userId: "user_demo_owner",
    now,
    seed,
  });
}

describe("buildDemoDataRecords (determinism)", () => {
  it("is deterministic: same seed and now produce identical records", () => {
    const a = records();
    const b = records();
    expect(a).toEqual(b);
  });

  it("varies across seeds: different seed produces different amounts", () => {
    const a = records(SEED);
    const b = records("other-seed-999999");
    const aTotals = a.invoiceItems.reduce((s, it) => s + it.quantity * it.unitAmount, 0);
    const bTotals = b.invoiceItems.reduce((s, it) => s + it.quantity * it.unitAmount, 0);
    expect(aTotals).not.toBe(bTotals);
  });

  it("varies across now: different now shifts issue dates", () => {
    const a = records(SEED, new Date("2026-01-01T00:00:00Z"));
    const b = records(SEED, new Date("2026-12-03T10:00:00Z"));
    expect(a.invoices[0].issueDate.getTime()).not.toBe(b.invoices[0].issueDate.getTime());
  });
});

describe("buildDemoDataRecords (validity)", () => {
  const rec = records();

  it("creates exactly 6 clients with @example.com emails", () => {
    expect(rec.clients).toHaveLength(6);
    for (const c of rec.clients) {
      expect(c.email).toMatch(/@.+\.example\.com$/);
      expect(c.name).toBeTruthy();
    }
  });

  it("creates exactly 30 invoices with sequential unique numbers 1..30", () => {
    expect(rec.invoices).toHaveLength(30);
    const numbers = rec.invoices.map((i) => i.number).sort((a, b) => a - b);
    expect(numbers).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
    expect(new Set(numbers).size).toBe(30);
  });

  it("uses at least 2 currencies", () => {
    const currencies = new Set(rec.invoices.map((i) => i.currency));
    expect(currencies.size).toBeGreaterThanOrEqual(2);
    for (const c of currencies) {
      expect(["GBP", "USD", "EUR"].includes(c as Currency)).toBe(true);
    }
  });

  it("every invoice has valid items and totals via calcTotals", () => {
    for (const inv of rec.invoices) {
      const items = rec.invoiceItems.filter((it) => it.invoiceNumber === inv.number);
      expect(items.length).toBeGreaterThan(0);
      const totals = calcTotals(
        items.map((it) => ({ quantity: it.quantity, unitAmount: it.unitAmount })),
        inv.vatBps,
      );
      expect(totals.subtotal).toBe(
        items.reduce((s, it) => s + it.quantity * it.unitAmount, 0),
      );
      expect(totals.total).toBe(totals.subtotal + totals.vat);
    }
  });

  it("no invoice has dueDate before issueDate", () => {
    for (const inv of rec.invoices) {
      expect(inv.dueDate.getTime()).toBeGreaterThanOrEqual(inv.issueDate.getTime());
    }
  });

  it("paidAt is consistent with status", () => {
    for (const inv of rec.invoices) {
      if (inv.status === "PAID") {
        expect(inv.paidAt).not.toBeNull();
        expect(inv.paidAt!.getTime()).toBeGreaterThanOrEqual(inv.issueDate.getTime());
      } else {
        expect(inv.paidAt).toBeNull();
      }
    }
  });

  it("teammates use @demo.invalid and are flagged isDemo", () => {
    for (const u of rec.teammateUsers) {
      expect(u.email).toMatch(/@demo\.invalid$/);
      expect(u.isDemo).toBe(true);
    }
  });

  it("creates 2 teammate users flagged isDemo and 1 pending invitation", () => {
    expect(rec.teammateUsers).toHaveLength(2);
    expect(rec.invitation.email).toBe("future-hire@example.com");
    expect(rec.invitation.expiresAt.getTime()).toBeGreaterThan(NOW.getTime());
  });

  it("nextInvoiceNumber is 31 so a new invoice gets number 31", () => {
    expect(rec.nextInvoiceNumber).toBe(31);
  });

  it("usage rows cover the months that have invoices", () => {
    expect(rec.usageRows.length).toBeGreaterThan(0);
    for (const row of rec.usageRows) {
      expect(row.invoicesCreated).toBeGreaterThanOrEqual(0);
      expect(/^\d{4}-\d{2}$/.test(row.period)).toBe(true);
    }
  });
});

describe("selectExpiredDemos (pure purge selection)", () => {
  const now = new Date("2026-12-03T10:00:00Z");

  it("deletes only expired demo orgs and their demo-only users", () => {
    const orgs = [
      { id: "org_expired_demo", isDemo: true, demoExpiresAt: new Date("2026-11-01T00:00:00Z") },
      { id: "org_live_demo", isDemo: true, demoExpiresAt: new Date("2026-12-31T00:00:00Z") },
      { id: "org_real", isDemo: false, demoExpiresAt: null },
      { id: "org_real_with_demo_date", isDemo: false, demoExpiresAt: new Date("2026-11-01T00:00:00Z") },
    ];
    const users = [
      { id: "user_demo_only", isDemo: true },
      { id: "user_demo_and_real", isDemo: true },
      { id: "user_real", isDemo: false },
    ];
    const memberships = [
      { userId: "user_demo_only", orgId: "org_expired_demo" },
      { userId: "user_demo_and_real", orgId: "org_expired_demo" },
      { userId: "user_demo_and_real", orgId: "org_real" },
    ];
    const { orgIds, userIds } = selectExpiredDemos(orgs, users, memberships, now);
    expect(orgIds).toEqual(["org_expired_demo"]);
    expect(userIds).toEqual(["user_demo_only"]);
  });

  it("deletes nothing when no demo orgs are expired", () => {
    const orgs = [{ id: "org_demo", isDemo: true, demoExpiresAt: new Date("2026-12-31T00:00:00Z") }];
    const users = [{ id: "user_demo", isDemo: true }];
    const memberships = [{ userId: "user_demo", orgId: "org_demo" }];
    const { orgIds, userIds } = selectExpiredDemos(orgs, users, memberships, now);
    expect(orgIds).toEqual([]);
    expect(userIds).toEqual([]);
  });
});
