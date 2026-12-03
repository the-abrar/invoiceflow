// src/app/dashboard/[orgSlug]/page.tsx
// Dashboard Overview page.
// Server component. Calls its own guard (requirePermission "invoice:read");
// MEMBER and OWNER may see it. The org id comes ONLY from the guard result.
// The only URL inputs are the org slug and the whitelisted ?cur= param.
// All invoice data flows through tenantDb(ctx.org.id) + calcTotals (same
// function as the invoice page, PDF and webhook), so dashboard numbers equal
// what users see on invoices. No raw SQL.
export const dynamic = "force-dynamic";

import { requireOrgPage } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { formatMoney, type Currency } from "@/lib/money";
import { isCurrency } from "@/lib/money";
import { loadDashboardRows } from "@/lib/dashboard-data";
import {
  computeKpis,
  currenciesWithActivity,
  deltaPercentTenths,
  monthlyRevenue,
  pickDefaultCurrency,
  type Kpis,
  type MonthlyBucket,
} from "@/lib/dashboard-stats";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { EmptyState } from "@/components/EmptyState";
import { RevenueChart } from "@/components/RevenueChart";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
  searchParams: Promise<{ cur?: string }>;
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

  const { org, role } = guard.ctx;
  const orgId = org.id;
  const isOwner = role === "OWNER";
  const now = new Date();

  // ?cur= whitelist: GBP | USD | EUR. Anything else falls back to the default.
  const requested = cur ?? "";
  const requestedCur = isCurrency(requested) ? (requested as Currency) : null;

  const { sent, paid, truncated } = await loadDashboardRows(guard.ctx, now);
  const rows = [...sent, ...paid];

  const allCurrencies = currenciesWithActivity(rows);
  const selectedCurrency: Currency =
    requestedCur != null && allCurrencies.includes(requestedCur)
      ? requestedCur
      : pickDefaultCurrency(rows, org.defaultCurrency);

  const kpis: Kpis = computeKpis(rows, { currency: selectedCurrency, now });
  const chartData: MonthlyBucket[] = monthlyRevenue(rows, { currency: selectedCurrency, now, months: 12 });

  const deltaTenths = deltaPercentTenths(kpis.revenueThisMonth, kpis.revenuePrevMonth);
  const deltaMinor = kpis.revenueThisMonth - kpis.revenuePrevMonth;

  const [memberCount, pendingCount, clientCount, invoiceCount] =
    (await Promise.all([
      (tenantDb(orgId).membership.count()) as unknown as Promise<number>,
      (tenantDb(orgId).invitation.count({
        where: { acceptedAt: null, expiresAt: { gt: now } },
      })) as unknown as Promise<number>,
      (tenantDb(orgId).client.count()) as unknown as Promise<number>,
      (tenantDb(orgId).invoice.count()) as unknown as Promise<number>,
    ])) as [number, number, number, number];

  const hasPaidRevenue = chartData.some((d) => d.amount > 0);
  const hasAnyInvoices = invoiceCount > 0;
  const showPills = allCurrencies.length >= 2;

  function revenueDeltaHint(): string {
    if (deltaTenths === null) return "vs last month: n/a";
    const abs = Math.abs(deltaTenths);
    const whole = Math.floor(abs / 10);
    const digit = abs % 10;
    const pctSign = deltaTenths >= 0 ? "+" : "-";
    const deltaAbs = Math.abs(deltaMinor);
    const deltaSign = deltaMinor >= 0 ? "+" : "-";
    return `${deltaSign}${formatMoney(deltaAbs, selectedCurrency)} (${pctSign}${whole}.${digit}%) vs last month`;
  }

  function KpiCard({
    label,
    value,
    hint,
    accent,
  }: {
    label: string;
    value: string;
    hint: string;
    accent?: boolean;
  }) {
    return (
      <div className={`bg-white p-5 rounded-lg border border-gray-100 shadow-sm ${accent ? "border-red-200" : ""}`}>
        <p className={`text-sm font-medium ${accent ? "text-red-700" : "text-gray-500"}`}>{label}</p>
        <p className={`text-2xl font-bold ${accent ? "text-red-700" : "text-gray-800"} mt-1`}>{value}</p>
        {hint && <p className={`text-xs ${accent ? "text-red-500" : "text-gray-600"} mt-1`}>{hint}</p>}
      </div>
    );
  }

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader
        title="Overview"
        subtitle={`Organization: ${org.name}`}
        right={
          <span
            className={`px-3 py-1.5 rounded-md text-xs font-medium uppercase tracking-wider ${
              isOwner ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-700"
            }`}
          >
            {role}
          </span>
        }
      />

      {showPills && (
        <div className="flex flex-wrap gap-2 mb-6">
          {allCurrencies.map((c) => (
            <a
              key={c}
              href={`/dashboard/${orgSlug}?cur=${c}`}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition ${
                c === selectedCurrency
                  ? "bg-blue-600 text-white"
                  : "bg-white text-gray-700 border border-gray-200 hover:bg-gray-50"
              }`}
            >
              {c}
            </a>
          ))}
          <span className="ml-auto py-1.5 text-xs text-gray-500">
            Amounts are never converted between currencies
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <KpiCard
          label="Revenue this month"
          value={formatMoney(kpis.revenueThisMonth, selectedCurrency)}
          hint={revenueDeltaHint()}
        />
        <KpiCard
          label="Pending"
          value={formatMoney(kpis.pending.amount, selectedCurrency)}
          hint={`${kpis.pending.count} invoice${kpis.pending.count === 1 ? "" : "s"} not yet due`}
        />
        <KpiCard
          label="Overdue"
          value={formatMoney(kpis.overdue.amount, selectedCurrency)}
          hint={`${kpis.overdue.count} overdue invoice${kpis.overdue.count === 1 ? "" : "s"}`}
          accent={kpis.overdue.count > 0}
        />
      </div>

      <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6 mb-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-2">Revenue, last 12 months</h2>
        <p className="text-xs text-gray-500 mb-4">Paid invoices by payment date, {selectedCurrency}</p>
        {hasAnyInvoices ? (hasPaidRevenue ? (
          <div className="h-72 w-full min-w-0">
            <RevenueChart data={chartData} currency={selectedCurrency} />
          </div>
        ) : (
          <EmptyState title="No paid invoices yet" description="No payments recorded in the last 12 months." />
        )) : (
          <EmptyState
            title={clientCount === 0 ? "Add a client first" : "Create your first invoice"}
            description={clientCount === 0 ? "Add a client before you can create an invoice." : "Send an invoice to start tracking revenue."}
          />
        )}
        {truncated && (
          <p className="mt-3 text-xs text-amber-700 bg-amber-50 p-3 rounded">
            Showing partial data
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <StatCard label="Members" value={memberCount} hint="Team members in this org" />
        <StatCard label="Pending invites" value={pendingCount} hint="AcceptedAt null, not expired" />
        <StatCard label="Clients" value={clientCount} hint="Clients in this organization" />
        <StatCard label="Invoices" value={invoiceCount} hint="All invoices in this org" />
      </div>

      <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Getting started</h2>
        <ul className="space-y-3">
          <li className="flex items-center gap-3">
            <svg className="w-5 h-5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            <span className="text-sm text-gray-800">Create your organization</span>
            <span className="ml-auto text-xs text-gray-600">Done</span>
          </li>
          {isOwner ? (
            <li className="flex items-center gap-3">
              <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <a
                href={`/dashboard/${orgSlug}/team`}
                className={`text-sm ${isOwner ? "text-blue-600 hover:underline" : "text-gray-600"}`}
              >
                Invite a teammate
              </a>
              <span className="ml-auto text-xs text-gray-600">Owner only</span>
            </li>
          ) : (
            <li className="flex items-center gap-3">
              <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <span className="text-sm text-gray-600">Invite a teammate</span>
              <span className="ml-auto text-xs text-gray-600">Owner only</span>
            </li>
          )}
          <li className="flex items-center gap-3">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <a
              href={`/dashboard/${orgSlug}/clients/new`}
              className={`text-sm ${clientCount > 0 ? "text-blue-600 hover:underline" : "text-gray-600"}`}
            >
              Add your first client
            </a>
            <span className="ml-auto text-xs text-gray-600">
              {clientCount > 0 ? "Done" : "Not started"}
            </span>
          </li>
          {isOwner && (
            <li className="flex items-center gap-3">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              <a
                href={`/dashboard/${orgSlug}/settings`}
                className={`text-sm text-blue-600 hover:underline`}
              >
                Add your business details
              </a>
              <span className="ml-auto text-xs text-gray-600">Not started</span>
            </li>
          )}
        </ul>
        <p className="mt-4 text-xs text-gray-500">
          All counts are real and scoped to this organization ({org.name}).
        </p>
      </div>
    </div>
  );
}
