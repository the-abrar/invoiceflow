import { requirePermission } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { getUsage } from "@/lib/plan-limits";
import { getInvoicesForOrg } from "@/app/dashboard/[orgSlug]/invoices/loader";
import { InvoiceDeleteDialog } from "@/app/dashboard/[orgSlug]/invoices/invoice-delete-dialog";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { SubmitButton } from "@/components/SubmitButton";
import { EmptyState } from "@/components/EmptyState";
import Link from "next/link";
import {
  formatInvoiceNumber,
  formatMoney,
  displayStatus,
  calcTotals,
  startOfTodayUTC,
} from "@/lib/money";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
  searchParams: Promise<{
    q?: string;
    status?: string;
    page?: string;
    sort?: string;
    dir?: string;
    created?: string;
  }>;
}

const STATUSES: { value: "all" | "draft" | "sent" | "paid" | "overdue"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "paid", label: "Paid" },
  { value: "overdue", label: "Overdue" },
];

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Invoices - ${orgSlug} - InvoiceFlow` };
}

function statusBadge(status: string) {
  const variant =
    status === "OVERDUE"
      ? "text-red-600 bg-red-50"
      : status === "SENT"
        ? "text-blue-600 bg-blue-50"
        : status === "PAID"
          ? "text-green-600 bg-green-50"
          : "text-gray-600 bg-gray-50";
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-medium ${variant}`}>
      {status}
    </span>
  );
}

export default async function InvoicesPage({ params, searchParams }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requirePermission(orgSlug, "invoice:read");
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.org.slug} />;
  }

  const orgId = guard.org.id;
  const plan = guard.org.plan as "FREE" | "PRO";
  const now = new Date();
  const usage = await getUsage({ orgId, plan, now });
  const isFree = plan === "FREE";
  const p = await searchParams;
  const rawQ = p.q ?? "";
  const rawStatus = p.status ?? "all";
  const rawPage = p.page ?? "1";
  const rawSort = p.sort ?? "number";
  const rawDir = p.dir ?? "desc";

  const q = rawQ.trim().slice(0, 100);
  const validStatuses: ReadonlySet<string> = new Set(STATUSES.map((s) => s.value));
  const status: "all" | "draft" | "sent" | "paid" | "overdue" =
    validStatuses.has(rawStatus) ? (rawStatus as "all" | "draft" | "sent" | "paid" | "overdue") : "all";
  const sort: "number" | "issue" | "due" = rawSort === "issue" || rawSort === "due" ? rawSort : "number";
  const dir: "asc" | "desc" = rawDir === "asc" ? "asc" : "desc";
  const pageNum = Math.max(1, parseInt(rawPage, 10) || 1);

  const flashCreated = p.created === "1";

  const { invoices, total, page: safePage, pageSize, pageCount } = await getInvoicesForOrg(guard, {
    q,
    status,
    page: pageNum,
    sort,
    dir,
  });

  // Tab counts: one grouped query for stored statuses, plus a computed overdue
  // count (SENT invoices whose due date is in the past). OVERDUE is never
  // stored, so it is computed separately.
  const grouped = (await tenantDb(orgId).invoice.groupBy({
    by: ["status"],
    _count: { status: true },
  })) as { status: string; _count: { status: number } }[];
  const statusCount: Record<string, number> = {};
  for (const g of grouped) {
    statusCount[g.status] = g._count.status;
  }
  const overdueCount = (await tenantDb(orgId).invoice.count({
    where: { status: "SENT", dueDate: { lt: startOfTodayUTC() } },
  })) as number;

  const tabCount = (value: "all" | "draft" | "sent" | "paid" | "overdue"): number => {
    if (value === "all") return total;
    if (value === "overdue") return overdueCount;
    return statusCount[value.toUpperCase()] ?? 0;
  };

  const from = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(safePage * pageSize, total);
  const isOwner = guard.role === "OWNER";
  const canWrite = guard.role === "OWNER" || guard.role === "MEMBER";

  const clientCount = (await tenantDb(orgId).client.count()) as number;

  const toggleDir = (field: "number" | "issue" | "due") =>
    sort === field && dir === "asc" ? ("desc" as const) : ("asc" as const);

  const pageUrl = (page: number, s: "number" | "issue" | "due" = sort, d: "asc" | "desc" = dir, st: string = status): string => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (s !== sort) params.set("sort", s);
    if (d !== dir) params.set("dir", d);
    if (st !== "all") params.set("status", st);
    params.set("page", String(page));
    return `/dashboard/${orgSlug}/invoices?${params.toString()}`;
  };

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader
        title="Invoices"
        subtitle="Invoice management"
        right={
          clientCount === 0 ? (
            <Link
              href={`/dashboard/${orgSlug}/clients/new`}
              className="pointer-events-none opacity-50 px-4 py-2 bg-gray-300 text-gray-500 rounded-md transition-colors"
              title="Add a client before creating an invoice"
            >
              New invoice
            </Link>
          ) : (
            <Link href={`/dashboard/${orgSlug}/invoices/new`}>
              <SubmitButton>New invoice</SubmitButton>
            </Link>
          )
        }
      />

      {flashCreated && (
        <div className="max-w-2xl mb-4 bg-green-50 border border-green-200 text-green-800 rounded-md p-3 text-sm">
          Invoice created.
        </div>
      )}

      {isFree && usage.limit != null && usage.used > 0 && (
        <div className="max-w-2xl mb-4 bg-blue-50 border border-blue-200 text-blue-800 rounded-md p-3 text-sm">
          {usage.used} of {usage.limit} invoices used this month {usage.allowed ? "" : "(limit reached)"}.
        </div>
      )}

      <form method="GET" className="mb-6 flex flex-col md:flex-row gap-3" aria-label="Search invoices">
        <label className="sr-only">Search by invoice number or client name</label>
        <input
          name="q"
          defaultValue={q}
          className="flex-1 px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:outline-none"
          aria-label="Search by invoice number or client name"
        />
        <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors">
          Search
        </button>
        {q && (
          <Link href={pageUrl(1)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors">
            Clear search
          </Link>
        )}
      </form>

      <div className="flex gap-2 overflow-x-auto mb-6">
        {STATUSES.map((tab) => {
          const active = status === tab.value;
          return (
            <Link
              key={tab.value}
              href={pageUrl(1, sort, dir, tab.value)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
                active ? "bg-blue-600 text-white" : "bg-white border border-gray-300 text-gray-600 hover:bg-gray-100"
              }`}
            >
              {tab.label} ({tabCount(tab.value)})
            </Link>
          );
        })}
      </div>

      {total === 0 ? (
        <EmptyState
          title={q ? "No results" : "No invoices yet"}
          description={
            q
              ? 'No invoices match your search.'
              : clientCount === 0
                ? "Add a client first, then create your first invoice."
                : "Create your first invoice to get started."
          }
          action={
            <Link
              href={clientCount === 0 ? `/dashboard/${orgSlug}/clients/new` : `/dashboard/${orgSlug}/invoices/new`}
            >
              <SubmitButton>{clientCount === 0 ? "Add a client first" : "Create your first invoice"}</SubmitButton>
            </Link>
          }
        />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-gray-700 min-w-full">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">
                    <Link
                      href={pageUrl(1, "number", toggleDir("number"))}
                      className="flex items-center gap-1 text-blue-600 hover:underline"
                      aria-sort={sort === "number" ? (dir === "asc" ? "ascending" : "descending") : undefined}
                    >
                      Number
                      {sort === "number" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                    </Link>
                  </th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">Client</th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">
                    <Link
                      href={pageUrl(1, "issue", toggleDir("issue"))}
                      className="flex items-center gap-1 text-blue-600 hover:underline"
                      aria-sort={sort === "issue" ? (dir === "asc" ? "ascending" : "descending") : undefined}
                    >
                      Issue date
                      {sort === "issue" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                    </Link>
                  </th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">
                    <Link
                      href={pageUrl(1, "due", toggleDir("due"))}
                      className="flex items-center gap-1 text-blue-600 hover:underline"
                      aria-sort={sort === "due" ? (dir === "asc" ? "ascending" : "descending") : undefined}
                    >
                      Due date
                      {sort === "due" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                    </Link>
                  </th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium text-right">Total</th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => {
                  const totals = calcTotals(
                    (invoice.items ?? []) as { quantity: number; unitAmount: number }[],
                    invoice.vatBps
                  );
                  const statusLabel = displayStatus({ status: invoice.status, dueDate: invoice.dueDate });
                  return (
                    <tr key={invoice.id} className="bg-white border-b border-gray-100 hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium">
                        <Link
                          href={`/dashboard/${orgSlug}/invoices/${invoice.id}`}
                          className="text-blue-600 hover:underline"
                        >
                          {formatInvoiceNumber(invoice.number)}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        {invoice.client ? (
                          <div>
                            <div className="font-medium">{invoice.client.name}</div>
                            <div className="text-xs text-gray-500">{invoice.client.email}</div>
                          </div>
                        ) : (
                          <span className="text-gray-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">{new Date(invoice.issueDate).toLocaleDateString()}</td>
                      <td className="px-4 py-3">{new Date(invoice.dueDate).toLocaleDateString()}</td>
                      <td className="px-4 py-3">{statusBadge(statusLabel)}</td>
                      <td className="px-4 py-3 text-right font-medium">
                        {formatMoney(totals.total, invoice.currency as "GBP" | "USD" | "EUR")}
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/dashboard/${orgSlug}/invoices/${invoice.id}`}
                          className="text-blue-600 hover:underline text-sm block"
                        >
                          View
                        </Link>
                        <a
                          href={`/dashboard/${orgSlug}/invoices/${invoice.id}/pdf`}
                          download
                          className="text-blue-600 hover:underline text-sm block mt-1"
                          aria-label={`Download PDF for ${formatInvoiceNumber(invoice.number)}`}
                        >
                          PDF
                        </a>
                        {invoice.status === "DRAFT" && canWrite && (
                          <Link
                            href={`/dashboard/${orgSlug}/invoices/${invoice.id}/edit`}
                            className="text-gray-600 hover:underline text-sm block mt-1"
                          >
                            Edit
                          </Link>
                        )}
                        {invoice.status === "DRAFT" && isOwner && (
                          <InvoiceDeleteDialog
                            key={`delete-${invoice.id}`}
                            orgSlug={orgSlug}
                            invoiceId={invoice.id}
                            invoiceNumber={formatInvoiceNumber(invoice.number)}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-sm">
            <p className="text-gray-600">
              Showing {from}-{to} of {total}
            </p>
            <div className="flex gap-2">
              {safePage > 1 && (
                <Link
                  href={pageUrl(safePage - 1)}
                  className="px-3 py-1.5 border border-gray-300 rounded-md text-gray-600 hover:bg-gray-100 transition-colors"
                >
                  Previous
                </Link>
              )}
              {safePage < pageCount && (
                <Link
                  href={pageUrl(safePage + 1)}
                  className="px-3 py-1.5 border border-gray-300 rounded-md text-gray-600 hover:bg-gray-100 transition-colors"
                >
                  Next
                </Link>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
