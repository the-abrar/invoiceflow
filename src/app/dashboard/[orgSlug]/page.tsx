import { requireOrgPage } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { getUsage } from "@/lib/plan-limits";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { StatCard } from "@/components/StatCard";
import { db } from "@/lib/db";
import { calcTotals, startOfTodayUTC } from "@/lib/money";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Overview - ${orgSlug} - InvoiceFlow` };
}

export default async function OverviewPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const { org, role } = guard.ctx;
  const isOwner = role === "OWNER";
  const orgId = org.id;
  const now = new Date();
  const today = startOfTodayUTC(now);
  const plan = org.plan as "FREE" | "PRO";
  const usage = await getUsage({ orgId, plan, now });

  const billing = await db.organization.findUnique({
    where: { id: orgId },
    select: { legalName: true, address: true },
  });
  const hasBusinessDetails = Boolean(billing?.legalName && billing?.address);

  const [memberCount, pendingCount, clientCount, invoiceCount] = await Promise.all([
    (tenantDb(orgId).membership.count()) as Promise<number>,
    (tenantDb(orgId).invitation.count({
      where: { acceptedAt: null, expiresAt: { gt: now } },
    })) as Promise<number>,
    (tenantDb(orgId).client.count()) as Promise<number>,
    (tenantDb(orgId).invoice.count()) as Promise<number>,
  ]);

  // Outstanding: sum of SENT invoice totals per currency (never mix currencies).
  const sentInvoices = (await tenantDb(orgId).invoice.findMany({
    where: { status: "SENT" },
    select: { id: true, currency: true, vatBps: true, items: { select: { quantity: true, unitAmount: true } } },
  })) as { id: string; currency: string; vatBps: number; items: { quantity: number; unitAmount: number }[] }[];
  const outstandingByCurrency: Record<string, number> = {};
  for (const inv of sentInvoices) {
    const totals = calcTotals(inv.items, inv.vatBps);
    outstandingByCurrency[inv.currency] = (outstandingByCurrency[inv.currency] ?? 0) + totals.total;
  }

  // Overdue: computed (SENT and due date before today). Never stored.
  const overdueCount = (await tenantDb(orgId).invoice.count({
    where: { status: "SENT", dueDate: { lt: today } },
  })) as number;

  const hasPendingInvite = pendingCount > 0;
  const hasMoreThanOneMember = memberCount > 1;
  const canInvite = isOwner && (hasMoreThanOneMember || hasPendingInvite);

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

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4 mb-8">
        <StatCard label="Plan" value={plan} hint={plan === "FREE" ? `Invoice limit: ${usage.used} of ${usage.limit} this month` : "Unlimited invoices per month"} />
        <StatCard label="Members" value={memberCount} hint="Team members in this org" />
        <StatCard label="Pending invites" value={pendingCount} hint="AcceptedAt null, not expired" />
        <StatCard label="Clients" value={clientCount} hint="Clients in this organization" />
        <StatCard label="Invoices" value={invoiceCount} hint="All invoices in this org" />
        <StatCard
          label="Overdue"
          value={overdueCount}
          hint="Sent invoices past their due date"
        />
        {Object.entries(outstandingByCurrency).map(([currency, total]) => (
          <StatCard
            key={currency}
            label={`Outstanding (${currency})`}
            value={total.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            hint="Sent invoices, not yet paid"
          />
        ))}
      </div>

      <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6 mb-8">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Getting started</h2>
        <ul className="space-y-3">
          <li className="flex items-center gap-3">
            <svg className="w-5 h-5 text-green-500" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
            <span className="text-sm text-gray-800">Create your organization</span>
            <span className="ml-auto text-xs text-gray-400">Done</span>
          </li>
          {isOwner ? (
            <li className="flex items-center gap-3">
              <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <a
                href={`/dashboard/${orgSlug}/team`}
                className={`text-sm ${canInvite ? "text-blue-600 hover:underline" : "text-gray-400"}`}
              >
                Invite a teammate
              </a>
              <span className="ml-auto text-xs text-gray-400">
                {canInvite ? "Done" : "Not started"}
              </span>
            </li>
          ) : (
            <li className="flex items-center gap-3">
              <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <span className="text-sm text-gray-400">Invite a teammate</span>
              <span className="ml-auto text-xs text-gray-400">Owner only</span>
            </li>
          )}
          <li className="flex items-center gap-3">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
            </svg>
            <a
              href={`/dashboard/${orgSlug}/clients/new`}
              className={`text-sm ${clientCount > 0 ? "text-blue-600 hover:underline" : "text-gray-400"}`}
            >
              Add your first client
            </a>
            <span className="ml-auto text-xs text-gray-400">
              {clientCount > 0 ? "Done" : "Not started"}
            </span>
          </li>
          {isOwner && (
            <li className={`flex items-center gap-3 ${hasBusinessDetails ? "" : "opacity-60"}`}>
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
              </svg>
              <a
                href={`/dashboard/${orgSlug}/settings`}
                className={`text-sm ${hasBusinessDetails ? "text-gray-600" : "text-blue-600 hover:underline"}`}
              >
                Add your business details
              </a>
              <span className="ml-auto text-xs text-gray-400">
                {hasBusinessDetails ? "Done" : "Not started"}
              </span>
            </li>
          )}
          <li className="flex items-center gap-3 opacity-60">
            <svg className="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
            </svg>
            <span className="text-sm text-gray-400">Create your first invoice</span>
            <span className="ml-auto text-xs text-gray-400">Coming Day 7</span>
          </li>
        </ul>
        <p className="mt-4 text-xs text-gray-500">
          All counts are real and scoped to this organization ({org.name}).
        </p>
      </div>
    </div>
  );
}
