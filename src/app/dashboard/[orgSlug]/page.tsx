// src/app/dashboard/[orgSlug]/page.tsx
// Dashboard Overview page — crisp bento-grid redesign.
// Server component. Calls its own guard (requirePermission "invoice:read");
// MEMBER and OWNER may see it. The org id comes ONLY from the guard result.
// All invoice data flows through tenantDb(ctx.org.id) + calcTotals, so dashboard
// numbers equal what users see on invoices. No raw SQL.
export const dynamic = "force-dynamic";

import { requireOrgPage } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { type Currency } from "@/lib/money";
import { isCurrency } from "@/lib/money";
import { loadDashboardRows } from "@/lib/dashboard-data";
import {
  computeKpis,
  currenciesWithActivity,
  deltaPercentTenths,
  invoiceTotalMinor,
  monthlyAggregates,
  pickDefaultCurrency,
  type InvoiceRow,
  type Kpis,
  type MonthlyAggregate,
} from "@/lib/dashboard-stats";
import Link from "next/link";
import { DashboardSubHeader } from "@/components/bento/DashboardSubHeader";
import { CollectionHealthCard } from "@/components/bento/CollectionHealthCard";
import { InvoicesBreakdownCard } from "@/components/bento/InvoicesBreakdownCard";
import { RevenueChart } from "@/components/RevenueChart";
import { RecentInvoicesTable } from "@/components/bento/RecentInvoicesTable";
import { NetBalanceCard } from "@/components/bento/NetBalanceCard";
import { RevenueByClientCard } from "@/components/bento/RevenueByClientCard";
import { EmptyState } from "@/components/EmptyState";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
  searchParams: Promise<{ cur?: string }>;
}

interface RecentInvoice {
  id: string;
  number: number;
  status: "DRAFT" | "SENT" | "PAID";
  currency: string;
  issueDate: Date | string;
  client: { name: string; email: string } | null;
  total: number;
}

interface RawInvoiceRow {
  id: string;
  number: number;
  status: "DRAFT" | "SENT" | "PAID";
  currency: string;
  vatBps: number;
  issueDate: Date;
  clientId: string;
  client: { name: string; email: string } | null;
  items: Array<{ quantity: number; unitAmount: number }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  const org = await db.organization.findUnique({ where: { slug: orgSlug }, select: { name: true } });
  return { title: `Overview - ${org?.name ?? orgSlug} - InvoiceFlow` };
}

export default async function OverviewPage({ params, searchParams }: PageProps) {
  const { orgSlug } = await params;
  const { cur } = await searchParams;

  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const { org } = guard.ctx;
  const orgId = org.id;
  const now = new Date();

  const requestedCur = isCurrency(cur ?? "") ? (cur as Currency) : null;

  const { sent, paid: paidRows, truncated } = await loadDashboardRows(guard.ctx, now);
  const rows = [...sent, ...paidRows];

  const allCurrencies = currenciesWithActivity(rows);
  const selectedCurrency: Currency =
    requestedCur != null && allCurrencies.includes(requestedCur)
      ? requestedCur
      : pickDefaultCurrency(rows, org.defaultCurrency);

  const kpis: Kpis = computeKpis(rows, { currency: selectedCurrency, now });
  const chartData: MonthlyAggregate[] = monthlyAggregates(rows, { currency: selectedCurrency, now, months: 12 });

  const deltaTenths = deltaPercentTenths(kpis.revenueThisMonth, kpis.revenuePrevMonth);
  const deltaMinor = kpis.revenueThisMonth - kpis.revenuePrevMonth;

  const [clientCount, invoiceCount] =
    (await Promise.all([
      (tenantDb(orgId).client.count()) as unknown as Promise<number>,
      (tenantDb(orgId).invoice.count()) as unknown as Promise<number>,
    ])) as [number, number];

  // Derived health metrics from real data.
  const paidCount = Math.max(0, invoiceCount - kpis.pending.count - kpis.overdue.count);
  const trackedTotal = paidCount + kpis.pending.count + kpis.overdue.count;
  const collectionRate = trackedTotal > 0 ? Math.round((paidCount / trackedTotal) * 1000) / 10 : 0;
  const onTimePayment = trackedTotal > 0 ? Math.round(((trackedTotal - kpis.overdue.count) / trackedTotal) * 1000) / 10 : 0;

  // Recent invoices (real records) for the table and client breakdown cards.
  const recentInvoicesRaw = (await tenantDb(orgId).invoice.findMany({
    orderBy: { issueDate: "desc" },
    take: 200,
    select: {
      id: true,
      number: true,
      status: true,
      currency: true,
      vatBps: true,
      issueDate: true,
      clientId: true,
      client: { select: { name: true, email: true } },
      items: { select: { quantity: true, unitAmount: true } },
    },
  })) as unknown as RawInvoiceRow[];

  const recentInvoices: RecentInvoice[] = recentInvoicesRaw.map((inv) => ({
    id: inv.id,
    number: inv.number,
    status: inv.status,
    currency: inv.currency,
    issueDate: inv.issueDate,
    client: inv.client,
    total: invoiceTotalMinor(inv as unknown as InvoiceRow),
  }));

  // Top clients by revenue (aggregated from real invoice records).
  const clientTotals = new Map<string, { name: string; amount: number }>();
  let grandTotal = 0;
  for (const inv of recentInvoicesRaw) {
    if (inv.status === "DRAFT") continue;
    const total = invoiceTotalMinor(inv as unknown as InvoiceRow);
    grandTotal += total;
    const entry = clientTotals.get(inv.clientId) ?? { name: inv.client?.name ?? "Unknown client", amount: 0 };
    entry.amount += total;
    clientTotals.set(inv.clientId, entry);
  }
  const topClients = [...clientTotals.values()]
    .sort((a, b) => b.amount - a.amount)
    .slice(6)
    .map((c) => ({ name: c.name, amount: c.amount, share: grandTotal > 0 ? (c.amount / grandTotal) * 100 : 0 }));

  const hasAnyInvoices = invoiceCount > 0;

  return (
    <div className="min-h-screen bg-[#F5F5F7]">
      <DashboardSubHeader orgSlug={orgSlug} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Row 1 */}
        <CollectionHealthCard
          collectionRate={collectionRate}
          onTimePayment={onTimePayment}
          totalInvoices={invoiceCount}
          delta={deltaTenths === null ? "+0.0%" : `${deltaMinor >= 0 ? "+" : "-"}${Math.abs(deltaTenths) / 10}%`}
          sparklineValues={chartData.map((d) => d.paid)}
        />
        <InvoicesBreakdownCard
          orgSlug={orgSlug}
          paid={chartData.reduce((s, d) => s + d.paid, 0)}
          pending={kpis.pending.amount}
          overdue={kpis.overdue.amount}
          currency={selectedCurrency}
        />

        {/* Row 2 */}
        <div className="lg:col-span-2 rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
          <RevenueChart data={chartData} currency={selectedCurrency} />
        </div>
        <RecentInvoicesTable invoices={recentInvoices} currency={selectedCurrency} />

        {/* Row 3 */}
        <NetBalanceCard
          netCollected={kpis.revenueThisMonth}
          currency={selectedCurrency}
          monthly={chartData.map((d) => ({
            label: d.label,
            collected: d.paid,
            outstanding: d.pending + d.overdue,
          }))}
        />
        <RevenueByClientCard
          clients={topClients.map((c) => ({ name: c.name, amount: c.amount, share: c.share }))}
          currency={selectedCurrency}
        />
      </div>

      {!hasAnyInvoices && (
        <div className="mt-8 rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-8 text-center">
          <EmptyState
            title={clientCount === 0 ? "Add a client first" : "Create your first invoice"}
            description={
              clientCount === 0
                ? "Add a client before you can create an invoice."
                : "Send an invoice to start tracking revenue."
            }
            action={
              <Link href={clientCount === 0 ? `/dashboard/${orgSlug}/clients/new` : `/dashboard/${orgSlug}/invoices/new`}>
                <button className="inline-flex items-center gap-2 px-4 py-2 bg-[#111111] text-white rounded-xl text-sm font-medium hover:bg-[#262626]">
                  {clientCount === 0 ? "Add a client first" : "Create your first invoice"}
                </button>
              </Link>
            }
          />
        </div>
      )}
      {truncated && (
        <p className="mt-4 text-xs text-[#6B7280] bg-[#F3F4F6] border border-[#E5E7EB] p-3 rounded-xl">
          Showing partial data
        </p>
      )}
    </div>
  );
}
