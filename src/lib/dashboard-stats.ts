// src/lib/dashboard-stats.ts
// Pure aggregation core for the dashboard Overview page.
// No database, no Next.js, no React. 100% pure and unit-tested.
//
// All amounts are integer minor units (pence/cents). Currencies are never
// mixed: every computation is scoped to exactly one currency.
//
// Input rows are minimal invoice rows as returned by the bounded dashboard
// loader (see src/lib/dashboard-data.ts):
//   { status, currency, vatBps, dueDate, paidAt, items: { quantity, unitAmount }[] }

import { calcTotals, startOfTodayUTC, type Currency } from "./money";

export interface InvoiceItemRow {
  quantity: number;
  unitAmount: number;
}

export interface InvoiceRow {
  status: "DRAFT" | "SENT" | "PAID";
  currency: Currency;
  vatBps: number;
  dueDate: Date | null;
  paidAt: Date | null;
  items: InvoiceItemRow[];
}

export interface Kpis {
  revenueThisMonth: number; // minor units, selected currency
  revenuePrevMonth: number; // minor units, selected currency
  pending: { amount: number; count: number }; // minor units + count, selected currency
  overdue: { amount: number; count: number }; // minor units + count, selected currency
}

export interface MonthlyBucket {
  key: string; // "YYYY-MM"
  label: string; // e.g. "Dec 26"
  amount: number; // minor units, selected currency
}

export interface MonthlyAggregate {
  key: string; // "YYYY-MM"
  label: string; // e.g. "Dec 26"
  paid: number; // minor units, selected currency (PAID, bucketed by paidAt)
  pending: number; // minor units, selected currency (SENT, not overdue, bucketed by dueDate)
  overdue: number; // minor units, selected currency (SENT, overdue, bucketed by dueDate)
}

// Invoice total in minor units, computed the same way as the invoice page,
// PDF and webhook (calcTotals per invoice) so the dashboard always equals
// what users see on invoices.
export function invoiceTotalMinor(row: InvoiceRow): number {
  return calcTotals(row.items, row.vatBps).total;
}

function startOfMonthUTC(d: Date): Date {
  const result = new Date(d);
  result.setUTCDate(1);
  result.setUTCHours(0, 0, 0, 0);
  return result;
}

export { startOfMonthUTC };

export function monthKeyUTC(d: Date): string {
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  return `${y}-${String(m).padStart(2, "0")}`;
}

export function addMonthsUTC(d: Date, n: number): Date {
  const result = new Date(d);
  result.setUTCMonth(result.getUTCMonth() + n);
  return result;
}

const MONTH_NAMES_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  const yy = String(y).slice(-2);
  return `${MONTH_NAMES_SHORT[m! - 1]} ${yy}`;
}

// Round half up to integer tenths of a percent.
// Returns null when previous is 0 (never divide by zero; callers show "n/a").
// Integer math only.
export function deltaPercentTenths(current: number, previous: number): number | null {
  if (previous === 0) return null;
  const delta = current - previous;
  const raw = (delta * 1000) / previous;
  return Math.floor(raw + 0.5);
}

// Metric definitions (documented in README and code):
//
//   Revenue   = sum of totals of PAID invoices, bucketed by paidAt (UTC).
//   Pending   = sum of totals of SENT invoices that are NOT overdue
//               (dueDate >= today).
//   Overdue   = sum of totals of SENT invoices with dueDate < today;
//               computed, never stored.
//   DRAFT     invoices count in none of the three.
//
// All buckets are UTC calendar months.
export function computeKpis(rows: InvoiceRow[], { currency, now }: { currency: Currency; now: Date }): Kpis {
  const today = startOfTodayUTC(now);
  const currentMonth = monthKeyUTC(now);
  const prevMonth = monthKeyUTC(addMonthsUTC(startOfMonthUTC(now), -1));

  let revenueThisMonth = 0;
  let revenuePrevMonth = 0;
  let pendingAmount = 0;
  let pendingCount = 0;
  let overdueAmount = 0;
  let overdueCount = 0;

  for (const row of rows) {
    if (row.currency !== currency) continue;

    if (row.status === "PAID") {
      const total = invoiceTotalMinor(row);
      if (row.paidAt && monthKeyUTC(row.paidAt) === currentMonth) revenueThisMonth += total;
      if (row.paidAt && monthKeyUTC(row.paidAt) === prevMonth) revenuePrevMonth += total;
    } else if (row.status === "SENT") {
      const total = invoiceTotalMinor(row);
      const overdue = row.dueDate != null && row.dueDate < today;
      if (overdue) {
        overdueAmount += total;
        overdueCount += 1;
      } else {
        pendingAmount += total;
        pendingCount += 1;
      }
    }
  }

  return {
    revenueThisMonth,
    revenuePrevMonth,
    pending: { amount: pendingAmount, count: pendingCount },
    overdue: { amount: overdueAmount, count: overdueCount },
  };
}

// Last `months` UTC calendar months including the current one, oldest to
// newest, with zero-filled months for months that have no revenue.
export function monthlyRevenue(
  rows: InvoiceRow[],
  { currency, now, months = 12 }: { currency: Currency; now: Date; months?: number },
): MonthlyBucket[] {
  const result: MonthlyBucket[] = [];
  const end = startOfMonthUTC(now); // first day of the current month
  for (let i = months - 1; i >= 0; i--) {
    const monthStart = addMonthsUTC(end, -i);
    const monthEnd = addMonthsUTC(monthStart, 1);
    const key = monthKeyUTC(monthStart);
    let amount = 0;
    for (const row of rows) {
      if (row.status !== "PAID") continue;
      if (row.currency !== currency) continue;
      if (!row.paidAt) continue;
      if (row.paidAt >= monthStart && row.paidAt < monthEnd) {
        amount += invoiceTotalMinor(row);
      }
    }
    result.push({ key, label: monthLabel(key), amount });
  }
  return result;
}

// Monthly aggregates for Paid, Pending and Overdue, scoped to a single
// currency so currencies are never mixed. Paid is bucketed by paidAt; Pending
// (SENT, not overdue) and Overdue (SENT, overdue) are bucketed by dueDate,
// giving a cash-flow style trend across the last `months` calendar months.
export function monthlyAggregates(
  rows: InvoiceRow[],
  { currency, now, months = 12 }: { currency: Currency; now: Date; months?: number },
): MonthlyAggregate[] {
  const today = startOfTodayUTC(now);
  const result: MonthlyAggregate[] = [];
  const end = startOfMonthUTC(now);
  for (let i = months - 1; i >= 0; i--) {
    const monthStart = addMonthsUTC(end, -i);
    const monthEnd = addMonthsUTC(monthStart, 1);
    const key = monthKeyUTC(monthStart);
    let paid = 0;
    let pending = 0;
    let overdue = 0;
    for (const row of rows) {
      if (row.currency !== currency) continue;
      const total = invoiceTotalMinor(row);
      if (row.status === "PAID" && row.paidAt && row.paidAt >= monthStart && row.paidAt < monthEnd) {
        paid += total;
      } else if (row.status === "SENT" && row.dueDate && row.dueDate >= monthStart && row.dueDate < monthEnd) {
        if (row.dueDate < today) {
          overdue += total;
        } else {
          pending += total;
        }
      }
    }
    result.push({ key, label: monthLabel(key), paid, pending, overdue });
  }
  return result;
}

// Distinct currencies that appear in `rows`, ordered by invoice count (most
// active first). Every invoice is counted exactly once per currency.
export function currenciesWithActivity(rows: InvoiceRow[]): Currency[] {
  const counts: Record<Currency, number> = { GBP: 0, USD: 0, EUR: 0 };
  for (const row of rows) {
    counts[row.currency] = (counts[row.currency] ?? 0) + 1;
  }
  const result: Currency[] = [];
  for (const c of ["GBP", "USD", "EUR"] as Currency[]) {
    if ((counts[c] ?? 0) > 0) result.push(c);
  }
  return result.sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0));
}

// Default currency for the dashboard:
//   1. the org's defaultCurrency, if it has data;
//   2. else the currency with the most activity;
//   3. else the org's defaultCurrency (no data at all).
export function pickDefaultCurrency(rows: InvoiceRow[], orgDefault: string): Currency {
  const activity = currenciesWithActivity(rows);
  const defaultCurrency = ["GBP", "USD", "EUR"].includes(orgDefault) ? (orgDefault as Currency) : undefined;
  if (defaultCurrency && activity.includes(defaultCurrency)) return defaultCurrency;
  if (activity.length > 0) return activity[0];
  return defaultCurrency ?? "GBP";
}

// Scale guard. Worst case per invoice: MAX_ITEMS * MAX_QUANTITY * MAX_UNIT_AMOUNT
// minor units. With DASHBOARD_MAX_ROWS invoices the sum must stay well below
// Number.MAX_SAFE_INTEGER (see src/lib/dashboard-data.ts).
export const MAX_SAFE_SUM_ASSERTION = Number.MAX_SAFE_INTEGER;

export function assertSafeInteger(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new Error(`dashboard-stats: ${label} is not an integer: ${value}`);
  }
  if (Math.abs(value) > Number.MAX_SAFE_INTEGER) {
    throw new Error(`dashboard-stats: ${label} exceeds MAX_SAFE_INTEGER: ${value}`);
  }
}
