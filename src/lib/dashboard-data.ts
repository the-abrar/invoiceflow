// src/lib/dashboard-data.ts
// Server-only dashboard data loader.
// All invoice reads go through tenantDb(ctx.org.id); the org id comes from the
// guard result, never from URL params. No raw SQL.
//
// Two bounded queries instead of one unbounded:
//   (a) all SENT invoices (feed Pending + Overdue)
//   (b) PAID invoices paid inside the 12-month window (feed Revenue chart)
// Each query is capped at DASHBOARD_MAX_ROWS; if either cap is hit the caller
// renders an amber "Showing partial data" note.
//
// Per-invoice VAT rounding (calcTotals) cannot be pushed into SQL groupBy, so
// aggregation happens in TypeScript over these bounded rows. Documented scale
// note in README: at larger scale this moves to SQL aggregation or a
// materialized summary table.
import { tenantDb } from "./tenant-db";
import {
  startOfMonthUTC,
  addMonthsUTC,
  type InvoiceRow,
  assertSafeInteger,
  MAX_SAFE_SUM_ASSERTION as MAX_SAFE_INTEGER,
} from "./dashboard-stats";

export const DASHBOARD_MAX_ROWS = 5000;

export interface DashboardRows {
  sent: InvoiceRow[];
  paid: InvoiceRow[];
  truncated: boolean;
}

const INVOICE_SELECT = {
  status: true,
  currency: true,
  vatBps: true,
  dueDate: true,
  paidAt: true,
  items: { select: { quantity: true, unitAmount: true } },
} as const;

/**
 * Load the raw invoice rows needed for the dashboard Overview page.
 * Returns rows plus a `truncated` flag; no formatting is done here.
 */
export async function loadDashboardRows(
  ctx: { org: { id: string } },
  now: Date,
  { maxRows = DASHBOARD_MAX_ROWS }: { maxRows?: number } = {},
): Promise<DashboardRows> {
  const orgId = ctx.org.id;
  const tenant = tenantDb(orgId);

  // Window: the current UTC calendar month and the 11 preceding months.
  const windowStart = addMonthsUTC(startOfMonthUTC(now), -11);

  const [sent, paid] = await Promise.all([
    (tenant.invoice.findMany({
      where: { status: "SENT" },
      select: INVOICE_SELECT,
      take: maxRows,
    })) as Promise<InvoiceRow[]>,
    (tenant.invoice.findMany({
      where: { status: "PAID", paidAt: { gte: windowStart } },
      select: INVOICE_SELECT,
      take: maxRows,
    })) as Promise<InvoiceRow[]>,
  ]);

  // Scale guard: the bounded fetch keeps the in-memory sum well below
  // MAX_SAFE_INTEGER. Worst case per invoice is 50 items x 10,000 qty x
  // 99,999,999 minor units (~5e13), so even 5,000 rows stays far below the
  // cap in practice; assert defensively and never log values.
  let runningTotal = 0;
  for (const row of [...sent, ...paid]) {
    runningTotal += row.items.reduce((s, i) => s + i.quantity * i.unitAmount, 0);
    if (runningTotal > MAX_SAFE_INTEGER) {
      throw new Error("dashboard-data: running subtotal exceeds MAX_SAFE_INTEGER");
    }
  }

  const truncated = sent.length >= maxRows || paid.length >= maxRows;

  // Assert every per-invoice total is a safe integer (calcTotals contract).
  for (const row of [...sent, ...paid]) {
    assertSafeInteger(row.items.reduce((s, i) => s + i.quantity * i.unitAmount, 0), "invoice subtotal");
  }

  return { sent, paid, truncated };
}
