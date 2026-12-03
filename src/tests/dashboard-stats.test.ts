// src/tests/dashboard-stats.test.ts
// Unit tests for the pure dashboard aggregation core (src/lib/dashboard-stats.ts).
// All amounts are integer minor units. Currencies are never mixed.
import { describe, it, expect } from "vitest";
import {
  computeKpis,
  currenciesWithActivity,
  deltaPercentTenths,
  invoiceTotalMinor,
  monthlyRevenue,
  pickDefaultCurrency,
  type InvoiceRow,
} from "@/lib/dashboard-stats";
import { calcTotals, MAX_ITEMS, MAX_QUANTITY, MAX_UNIT_AMOUNT } from "@/lib/money";

function row(overrides: Partial<InvoiceRow> = {}): InvoiceRow {
  return {
    status: "SENT",
    currency: "GBP",
    vatBps: 0,
    dueDate: null,
    paidAt: null,
    items: [{ quantity: 1, unitAmount: 1000 }],
    ...overrides,
  };
}

function paidAt(iso: string): Date {
  return new Date(iso);
}

describe("invoiceTotalMinor", () => {
  it("uses calcTotals so dashboard totals equal invoice page totals", () => {
    const r = row({ items: [{ quantity: 2, unitAmount: 1000 }], vatBps: 2000 });
    expect(invoiceTotalMinor(r)).toBe(calcTotals(r.items, r.vatBps).total);
  });

  it("VAT rounding per invoice: subtotal 1005 at 20% -> total 1206", () => {
    expect(row({ items: [{ quantity: 1, unitAmount: 1005 }], vatBps: 2000 }).items).toEqual([{ quantity: 1, unitAmount: 1005 }]);
    expect(invoiceTotalMinor(row({ items: [{ quantity: 1, unitAmount: 1005 }], vatBps: 2000 }))).toBe(1206);
  });

  it("VAT rounding per invoice: subtotal 999 at 20% -> total 1199", () => {
    expect(invoiceTotalMinor(row({ items: [{ quantity: 1, unitAmount: 999 }], vatBps: 2000 }))).toBe(1199);
  });
});

describe("per-currency separation", () => {
  it("a GBP invoice never affects USD numbers", () => {
    const now = new Date("2026-12-15T10:00:00Z");
    const gbp = row({ status: "PAID", currency: "GBP", paidAt: paidAt("2026-12-05T00:00:00Z"), items: [{ quantity: 1, unitAmount: 100000 }] });
    const usd = row({ status: "PAID", currency: "USD", paidAt: paidAt("2026-12-05T00:00:00Z"), items: [{ quantity: 1, unitAmount: 900000 }] });
    const kpis = computeKpis([gbp, usd], { currency: "USD", now });
    expect(kpis.revenueThisMonth).toBe(900000);
    expect(kpis.pending.amount).toBe(0);
    expect(kpis.overdue.amount).toBe(0);

    const gbpKpis = computeKpis([gbp, usd], { currency: "GBP", now });
    expect(gbpKpis.revenueThisMonth).toBe(100000);
  });
});

describe("computeKpis", () => {
  const now = new Date("2026-12-15T10:00:00Z"); // today = 2026-12-15

  it("empty input gives zeros", () => {
    const kpis = computeKpis([], { currency: "GBP", now });
    expect(kpis.revenueThisMonth).toBe(0);
    expect(kpis.revenuePrevMonth).toBe(0);
    expect(kpis.pending).toEqual({ amount: 0, count: 0 });
    expect(kpis.overdue).toEqual({ amount: 0, count: 0 });
  });

  it("DRAFT invoices count in none of the three", () => {
    const draft = row({ status: "DRAFT", items: [{ quantity: 1, unitAmount: 50000 }] });
    const kpis = computeKpis([draft], { currency: "GBP", now });
    expect(kpis.revenueThisMonth).toBe(0);
    expect(kpis.pending).toEqual({ amount: 0, count: 0 });
    expect(kpis.overdue).toEqual({ amount: 0, count: 0 });
  });

  it("PAID revenue is bucketed by paidAt, not created/issue dates", () => {
    // Created long ago, paid this month -> counts this month.
    const oldCreatedPaidThisMonth = row({
      status: "PAID",
      currency: "GBP",
      paidAt: paidAt("2026-12-10T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 10000 }],
    });
    // Created this month, paid last month -> counts last month (prev month revenue).
    const createdThisMonthPaidLastMonth = row({
      status: "PAID",
      currency: "GBP",
      paidAt: paidAt("2026-11-20T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 20000 }],
    });
    const kpis = computeKpis([oldCreatedPaidThisMonth, createdThisMonthPaidLastMonth], { currency: "GBP", now });
    expect(kpis.revenueThisMonth).toBe(10000);
    expect(kpis.revenuePrevMonth).toBe(20000);
  });

  it("month boundary: paid 2026-12-31T23:59:59Z is Dec, paid 2027-01-01T00:00:00Z is Jan", () => {
    const dec = row({
      status: "PAID",
      currency: "GBP",
      paidAt: paidAt("2026-12-31T23:59:59Z"),
      items: [{ quantity: 1, unitAmount: 1000 }],
    });
    const jan = row({
      status: "PAID",
      currency: "GBP",
      paidAt: paidAt("2027-01-01T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 2000 }],
    });
    const kpis = computeKpis([dec, jan], { currency: "GBP", now });
    expect(kpis.revenueThisMonth).toBe(1000); // Dec buckets into current month
    expect(kpis.revenuePrevMonth).toBe(0); // Jan is next month, not prev month
  });

  it("year rollover: prev month of Jan 2027 is Dec 2026", () => {
    const janNow = new Date("2027-01-05T10:00:00Z");
    const decPaid = row({
      status: "PAID",
      currency: "GBP",
      paidAt: paidAt("2026-12-31T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 7000 }],
    });
    const janPaid = row({
      status: "PAID",
      currency: "GBP",
      paidAt: paidAt("2027-01-02T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 8000 }],
    });
    const kpis = computeKpis([decPaid, janPaid], { currency: "GBP", now: janNow });
    expect(kpis.revenueThisMonth).toBe(8000); // Jan 2027
    expect(kpis.revenuePrevMonth).toBe(7000); // Dec 2026
  });

  it("overdue boundary: due yesterday = overdue, due today = pending", () => {
    const yesterday = new Date(Date.UTC(2026, 11, 14)); // 2026-12-14
    const today = new Date(Date.UTC(2026, 11, 15)); // 2026-12-15
    const overdueInv = row({ status: "SENT", currency: "GBP", dueDate: yesterday, items: [{ quantity: 1, unitAmount: 10000 }] });
    const pendingInv = row({ status: "SENT", currency: "GBP", dueDate: today, items: [{ quantity: 1, unitAmount: 20000 }] });
    const kpis = computeKpis([overdueInv, pendingInv], { currency: "GBP", now });
    expect(kpis.overdue).toEqual({ amount: 10000, count: 1 });
    expect(kpis.pending).toEqual({ amount: 20000, count: 1 });
  });

  it("PAID invoice with a past due date is never overdue", () => {
    const pastDue = row({
      status: "PAID",
      currency: "GBP",
      dueDate: new Date(Date.UTC(2026, 11, 10)), // 2026-12-10, in the past
      paidAt: paidAt("2026-12-12T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 50000 }],
    });
    const kpis = computeKpis([pastDue], { currency: "GBP", now });
    expect(kpis.overdue).toEqual({ amount: 0, count: 0 });
    expect(kpis.revenueThisMonth).toBe(50000);
  });

  it("SENT not yet due is pending; SENT overdue is overdue", () => {
    const futureDue = new Date(Date.UTC(2026, 11, 20)); // 2026-12-20, after today
    const pendingInv = row({ status: "SENT", currency: "GBP", dueDate: futureDue, items: [{ quantity: 1, unitAmount: 30000 }] });
    const kpis = computeKpis([pendingInv], { currency: "GBP", now });
    expect(kpis.pending).toEqual({ amount: 30000, count: 1 });
    expect(kpis.overdue).toEqual({ amount: 0, count: 0 });
  });
});

describe("monthlyRevenue", () => {
  const now = new Date("2026-12-15T10:00:00Z");

  it("returns exactly 12 ordered buckets, oldest to newest, zero-filled", () => {
    const data = monthlyRevenue([], { currency: "GBP", now });
    expect(data.length).toBe(12);
    expect(data[0].key).toBe("2026-01");
    expect(data[11].key).toBe("2026-12");
    expect(data[0].label).toBe("Jan 26");
    expect(data[11].label).toBe("Dec 26");
    for (const d of data) expect(d.amount).toBe(0);
  });

  it("buckets PAID revenue by paidAt month, zero months stay 0", () => {
    const mar = row({
      status: "PAID",
      currency: "GBP",
      paidAt: paidAt("2026-03-10T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 5000 }],
    });
    const dec = row({
      status: "PAID",
      currency: "GBP",
      paidAt: paidAt("2026-12-05T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 9000 }],
    });
    const data = monthlyRevenue([mar, dec], { currency: "GBP", now });
    const byKey = Object.fromEntries(data.map((d) => [d.key, d.amount]));
    expect(byKey["2026-03"]).toBe(5000);
    expect(byKey["2026-12"]).toBe(9000);
    expect(byKey["2026-01"]).toBe(0);
    expect(byKey["2026-06"]).toBe(0);
  });

  it("only counts the selected currency", () => {
    const gbp = row({
      status: "PAID",
      currency: "GBP",
      paidAt: paidAt("2026-06-01T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 1000 }],
    });
    const usd = row({
      status: "PAID",
      currency: "USD",
      paidAt: paidAt("2026-06-01T00:00:00Z"),
      items: [{ quantity: 1, unitAmount: 50000 }],
    });
    const data = monthlyRevenue([gbp, usd], { currency: "GBP", now });
    expect(data.find((d) => d.key === "2026-06")!.amount).toBe(1000);
    const usdData = monthlyRevenue([gbp, usd], { currency: "USD", now });
    expect(usdData.find((d) => d.key === "2026-06")!.amount).toBe(50000);
  });

  it("every output amount is an integer", () => {
    const data = monthlyRevenue([row({ status: "PAID", currency: "GBP", paidAt: paidAt("2026-12-01T00:00:00Z"), items: [{ quantity: 3, unitAmount: 100 }] })], { currency: "GBP", now });
    for (const d of data) expect(Number.isInteger(d.amount)).toBe(true);
  });
});

describe("deltaPercentTenths", () => {
  it("zero previous returns null (never divide by zero)", () => {
    expect(deltaPercentTenths(100, 0)).toBeNull();
    expect(deltaPercentTenths(0, 0)).toBeNull();
  });

  it("rounds half up to integer tenths", () => {
    // +50% exactly -> 500 tenths
    expect(deltaPercentTenths(150, 100)).toBe(500);
    // +33.0% -> 330 tenths
    expect(deltaPercentTenths(133, 100)).toBe(330);
    // -50% -> -500 tenths
    expect(deltaPercentTenths(50, 100)).toBe(-500);
    // round half up: 12.5% -> 125 tenths
    expect(deltaPercentTenths(1125, 1000)).toBe(125);
    // negative round half up (towards +inf): -12.5% -> -125 tenths
    expect(deltaPercentTenths(875, 1000)).toBe(-125);
  });

  it("returns an integer or null", () => {
    expect(deltaPercentTenths(100, 100)).toBe(0);
    const r = deltaPercentTenths(123, 456);
    if (r !== null) expect(Number.isInteger(r)).toBe(true);
  });
});

describe("currenciesWithActivity and pickDefaultCurrency", () => {
  it("orders currencies by activity count", () => {
    const rows = [
      row({ currency: "GBP" }),
      row({ currency: "GBP" }),
      row({ currency: "USD" }),
      row({ currency: "EUR" }),
      row({ currency: "EUR" }),
    ];
    expect(currenciesWithActivity(rows)).toEqual(["GBP", "EUR", "USD"]);
  });

  it("picks org default when it has data", () => {
    expect(pickDefaultCurrency([row({ currency: "GBP" })], "GBP")).toBe("GBP");
    expect(pickDefaultCurrency([row({ currency: "USD" })], "GBP")).toBe("USD");
  });

  it("picks most active currency when org default has no data", () => {
    const rows = [row({ currency: "EUR" }), row({ currency: "EUR" }), row({ currency: "GBP" })];
    expect(pickDefaultCurrency(rows, "USD")).toBe("EUR");
  });

  it("falls back to org default when there is no data", () => {
    expect(pickDefaultCurrency([], "GBP")).toBe("GBP");
    expect(pickDefaultCurrency([], "USD")).toBe("USD");
  });
});

describe("outputs are integers and within safe bounds", () => {
  it("every computeKpis output is an integer", () => {
    const rows = [
      row({ status: "PAID", currency: "GBP", paidAt: paidAt("2026-12-01T00:00:00Z"), items: [{ quantity: 1, unitAmount: 100 }] }),
      row({ status: "SENT", currency: "USD", dueDate: new Date(Date.UTC(2026, 11, 20)), items: [{ quantity: 2, unitAmount: 250 }] }),
    ];
    const kpis = computeKpis(rows, { currency: "GBP", now: new Date("2026-12-15T00:00:00Z") });
    expect(Number.isInteger(kpis.revenueThisMonth)).toBe(true);
    expect(Number.isInteger(kpis.revenuePrevMonth)).toBe(true);
    expect(Number.isInteger(kpis.pending.amount)).toBe(true);
    expect(Number.isInteger(kpis.pending.count)).toBe(true);
    expect(Number.isInteger(kpis.overdue.amount)).toBe(true);
    expect(Number.isInteger(kpis.overdue.count)).toBe(true);
  });

  it("worst-case per-invoice total stays below MAX_SAFE_INTEGER", () => {
    const maxPerInvoice = MAX_ITEMS * MAX_QUANTITY * MAX_UNIT_AMOUNT;
    expect(maxPerInvoice).toBeLessThan(Number.MAX_SAFE_INTEGER);
    // A single max invoice is still a valid integer total.
    const maxRow = row({
      currency: "GBP",
      items: Array.from({ length: MAX_ITEMS }, () => ({ quantity: MAX_QUANTITY, unitAmount: MAX_UNIT_AMOUNT })),
    });
    expect(Number.isInteger(invoiceTotalMinor(maxRow))).toBe(true);
  });
});
