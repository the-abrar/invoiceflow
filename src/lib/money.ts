// src/lib/money.ts
// Money helpers for invoiceflow.
// All amounts are integer minor units (pence/cents). No floats anywhere.
// VAT is calculated ONCE on the invoice subtotal, not per line, rounded
// half-up using integer math only:
//   vat = Math.floor((subtotal * vatBps + 5000) / 10000)
// Worked example: subtotal 999 at 2000 bps (20%): 999*2000 = 1,998,000
//   (+ 5000 = 2,003,000) / 10000 = 200.3 -> floor 200 (199.8 rounds to 200).

export type Currency = "GBP" | "USD" | "EUR";

export const CURRENCIES: Currency[] = ["GBP", "USD", "EUR"];

export function isCurrency(value: string): value is Currency {
  return CURRENCIES.includes(value as Currency);
}

// Limits. Chosen to stay far below Number.MAX_SAFE_INTEGER
// (9,007,199,254,740,991). Worst case line total:
// MAX_QUANTITY * MAX_UNIT_AMOUNT = 10,000 * 99,999,999 = 999,999,990,000,
// which fits safely with room to sum up to MAX_ITEMS of them.
export const MAX_ITEMS = 50;
export const MAX_QUANTITY = 10_000; // positive integer
export const MAX_UNIT_AMOUNT = 99_999_999; // minor units (~£/€/$ 999,999.99)
export const MAX_VAT_BPS = 10_000; // 100%

export function lineTotal(quantity: number, unitAmount: number): number {
  return quantity * unitAmount;
}

export interface InvoiceTotals {
  subtotal: number; // minor units
  vat: number; // minor units
  total: number; // minor units
}

export function calcTotals(items: { quantity: number; unitAmount: number }[], vatBps: number): InvoiceTotals {
  let subtotal = 0;
  for (const item of items) {
    subtotal += lineTotal(item.quantity, item.unitAmount);
  }
  const vat = Math.floor((subtotal * vatBps + 5000) / 10000);
  const total = subtotal + vat;
  return { subtotal, vat, total };
}

export type MoneyParseResult = { ok: true; minor: number } | { ok: false; error: string };

// Strict decimal-string parsing WITHOUT floating point math.
// Accepts "12", "12.5", "12.50", "1,234.56" (thousands commas in groups of 3).
// Rejects negatives, more than 2 decimals, letters, empty, exponent notation,
// values above MAX_UNIT_AMOUNT.
export function parseMoneyToMinor(input: string): MoneyParseResult {
  const trimmed = (input ?? "").trim();
  if (trimmed === "") {
    return { ok: false, error: "Enter an amount" };
  }
  if (trimmed.startsWith("-")) {
    return { ok: false, error: "Amount cannot be negative" };
  }
  if (/[eE]/.test(trimmed)) {
    return { ok: false, error: "Amount cannot use exponent notation" };
  }
  // digits with optional thousands commas (groups of 3) and up to 2 decimals,
  // or plain digits without commas. Commas must be validly placed.
  const m =
    /^(\d{1,3}(?:,\d{3})*)(?:\.(\d{1,2}))?$/.exec(trimmed) ??
    /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!m) {
    return { ok: false, error: "Enter a valid amount (up to 2 decimal places)" };
  }
  const intPart = m[1].replace(/,/g, "");
  const frac = (m[2] ?? "").padEnd(2, "0").slice(0, 2);
  const minor = parseInt(intPart, 10) * 100 + parseInt(frac, 10);
  if (minor > MAX_UNIT_AMOUNT) {
    return { ok: false, error: `Amount must not exceed ${formatMoney(MAX_UNIT_AMOUNT, "GBP")}` };
  }
  return { ok: true, minor };
}

export type PercentParseResult = { ok: true; bps: number } | { ok: false; error: string };

// Parses a percentage string to basis points (up to 2 decimals), range 0..100.
// "20", "20.0", "5.5", "0" -> 2000, 2000, 550, 0 bps. No floats.
export function parsePercentToBps(input: string): PercentParseResult {
  const trimmed = (input ?? "").trim();
  if (trimmed === "") {
    return { ok: false, error: "Enter a VAT percentage" };
  }
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(trimmed);
  if (!m) {
    return { ok: false, error: "Enter a valid percentage (up to 2 decimals)" };
  }
  const bps = parseInt(m[1], 10) * 100 + parseInt((m[2] ?? "").padEnd(2, "0").slice(0, 2), 10);
  if (bps > MAX_VAT_BPS) {
    return { ok: false, error: "VAT must be between 0% and 100%" };
  }
  return { ok: true, bps };
}

// Display only: Intl.NumberFormat on minor / 100. Never used for calculation.
export function formatMoney(minor: number, currency: Currency): string {
  if (!isCurrency(currency)) {
    throw new Error(`Unknown currency: ${currency}`);
  }
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

// For edit forms: 1050 -> "10.50", 0 -> "0.00". Integer math only.
export function minorToInputString(minor: number): string {
  const abs = Math.abs(minor);
  const units = Math.floor(abs / 100);
  const cents = abs % 100;
  return `${units}.${String(cents).padStart(2, "0")}`;
}

export function formatBps(bps: number): string {
  if (bps % 100 === 0) {
    return `${bps / 100}%`;
  }
  const major = Math.floor(bps / 100);
  const minor = bps % 100;
  return `${major}.${String(minor).padStart(2, "0").replace(/0+$/, "")}%`;
}

// ---- Date helpers (UTC date-only) ----

export function parseDateOnly(input: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input ?? "");
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) return null;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) return null; // rejects 2026-02-30
  return new Date(Date.UTC(year, month - 1, day)); // UTC midnight
}

export function toDateInputValue(date: Date): string {
  const y = date.getUTCFullYear();
  const mo = date.getUTCMonth() + 1;
  const d = date.getUTCDate();
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function addDays(date: Date, n: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + n);
  return result;
}

export function startOfTodayUTC(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

// ---- Invoice status + number formatting ----

export function displayStatus(invoice: { status: string; dueDate: Date }, now: Date = new Date()): string {
  if (invoice.status === "SENT" && invoice.dueDate < startOfTodayUTC(now)) {
    return "OVERDUE";
  }
  return invoice.status;
}

export function formatInvoiceNumber(n: number): string {
  return `INV-${String(n).padStart(4, "0")}`;
}
