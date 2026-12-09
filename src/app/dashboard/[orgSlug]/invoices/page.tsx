import { requirePermission } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { getUsage } from "@/lib/plan-limits";
import { getInvoicesForOrg } from "@/app/dashboard/[orgSlug]/invoices/loader";
import { InvoiceDeleteDialog } from "@/app/dashboard/[orgSlug]/invoices/invoice-delete-dialog";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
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

const STATUS_VARIANT: Record<string, string> = {
  PAID: "bg-[#DCFCE7] text-[#166534] border-[#86EFAC]",
  SENT: "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]",
  DRAFT: "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]",
  OVERDUE: "bg-[#D97706]/20 text-[#9A3412] border-[#D97706]/30",
  VOID: "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]",
};

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Invoices - ${orgSlug} - InvoiceFlow` };
}

function statusBadge(status: string) {
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl text-xs font-medium border ${STATUS_VARIANT[status] ?? STATUS_VARIANT.DRAFT}`}>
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
    <div className="min-h-screen">
      <PageHeader
        title="Invoices"
        subtitle="Invoice management"
        right={
          clientCount === 0 ? (
            <Link
              href={`/dashboard/${orgSlug}/clients/new`}
              className="pointer-events-none opacity-50 px-4 py-2 text-[#111111]/50 rounded-xl border border-[#E5E7EB] bg-white text-sm transition-colors"
              title="Add a client before creating an invoice"
            >
              New invoice
            </Link>
          ) : (
            <Link href={`/dashboard/${orgSlug}/invoices/new`}>
              <Button variant="primary">New invoice</Button>
            </Link>
          )
        }
      />

      {flashCreated && (
        <div className="max-w-2xl mb-4 rounded-xl bg-[#DCFCE7] border border-[#86EFAC] text-[#166534] p-3 text-sm">
          Invoice created.
        </div>
      )}

      {isFree && usage.limit != null && usage.used > 0 && (
        <div className="max-w-2xl mb-4 rounded-xl bg-[#DCFCE7] border border-[#86EFAC] text-[#166534] p-3 text-sm">
          {usage.used} of {usage.limit} invoices used this month {usage.allowed ? "" : "(limit reached)"}.
        </div>
      )}

      <form method="GET" className="mb-6 flex flex-col md:flex-row gap-3" aria-label="Search invoices">
        <label className="sr-only">Search by invoice number or client name</label>
        <input
          name="q"
          defaultValue={q}
          className="w-full md:flex-1 min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all"
          aria-label="Search by invoice number or client name"
        />
        <Button variant="primary" type="submit">
          Search
        </Button>
        {q && (
          <Link href={pageUrl(1)} className="px-4 py-2 text-[#6B7280] rounded-xl border border-[#E5E7EB] bg-white text-sm hover:bg-[#F3F4F6] transition-all">
            Clear search
          </Link>
        )}
      </form>

      <div className="flex gap-2 overflow-x-auto mb-8">
        {STATUSES.map((tab) => {
          const active = status === tab.value;
          return (
            <Link
              key={tab.value}
              href={pageUrl(1, sort, dir, tab.value)}
              className={`px-3 py-1.5 rounded-xl text-sm font-medium transition-all ${
                active
                  ? "bg-[#111111] text-white shadow-xs"
                  : "text-[#6B7280] border border-[#E5E7EB] hover:bg-[#F3F4F6] hover:text-[#111111]"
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
              <Button variant="primary">{clientCount === 0 ? "Add a client first" : "Create your first invoice"}</Button>
            </Link>
          }
        />
      ) : (
        <>
          <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden">
            <table className="w-full text-left text-sm text-[#111111] min-w-full border-collapse">
              <thead>
                <tr className="bg-[#F3F4F6] border-b border-[#F3F4F6]">
                  <th scope="col" aria-sort={sort === "number" ? (dir === "asc" ? "ascending" : "descending") : undefined} className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">
                    <Link
                      href={pageUrl(1, "number", toggleDir("number"))}
                      className="flex items-center gap-1 text-[#16A34A] hover:underline"
                    >
                      Number
                      {sort === "number" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                    </Link>
                  </th>
                  <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Client</th>
                  <th scope="col" aria-sort={sort === "issue" ? (dir === "asc" ? "ascending" : "descending") : undefined} className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">
                    <Link
                      href={pageUrl(1, "issue", toggleDir("issue"))}
                      className="flex items-center gap-1 text-[#16A34A] hover:underline"
                    >
                      Issue date
                      {sort === "issue" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                    </Link>
                  </th>
                  <th scope="col" aria-sort={sort === "due" ? (dir === "asc" ? "ascending" : "descending") : undefined} className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">
                    <Link
                      href={pageUrl(1, "due", toggleDir("due"))}
                      className="flex items-center gap-1 text-[#16A34A] hover:underline"
                    >
                      Due date
                      {sort === "due" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                    </Link>
                  </th>
                  <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Status</th>
                  <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium text-right">Total</th>
                  <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Actions</th>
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
                    <tr key={invoice.id} className="border-b border-[#F3F4F6] hover:bg-[#F9FAFB] transition-colors">
                      <td className="px-4 py-3 font-medium">
                        <Link
                          href={`/dashboard/${orgSlug}/invoices/${invoice.id}`}
                          className="text-[#16A34A] hover:underline"
                        >
                          {formatInvoiceNumber(invoice.number)}
                        </Link>
                      </td>
                      <td className="px-4 py-3">
                        {invoice.client ? (
                          <div>
                            <div className="font-medium">{invoice.client.name}</div>
                            <div className="text-xs text-[#6B7280]">{invoice.client.email}</div>
                          </div>
                        ) : (
                          <span className="text-[#9CA3AF]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3">{new Date(invoice.issueDate).toLocaleDateString()}</td>
                      <td className="px-4 py-3">{new Date(invoice.dueDate).toLocaleDateString()}</td>
                      <td className="px-4 py-3">{statusBadge(statusLabel)}</td>
                      <td className="px-4 py-3 text-right font-medium tabular-nums">
                        {formatMoney(totals.total, invoice.currency as "GBP" | "USD" | "EUR")}
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/dashboard/${orgSlug}/invoices/${invoice.id}`}
                          className="text-[#16A34A] hover:underline text-sm block"
                        >
                          View
                        </Link>
                        <a
                          href={`/dashboard/${orgSlug}/invoices/${invoice.id}/pdf`}
                          download
                          className="text-[#16A34A] hover:underline text-sm block mt-1"
                          aria-label={`Download PDF for ${formatInvoiceNumber(invoice.number)}`}
                        >
                          PDF
                        </a>
                        {invoice.status === "DRAFT" && canWrite && (
                          <Link
                            href={`/dashboard/${orgSlug}/invoices/${invoice.id}/edit`}
                            className="text-[#6B7280] hover:underline text-sm block mt-1"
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
            <p className="text-[#6B7280]">
              Showing {from}-{to} of {total}
            </p>
            <div className="flex gap-2">
              {safePage > 1 && (
                <Link
                  href={pageUrl(safePage - 1)}
                  className="px-3.5 py-2 rounded-xl text-[#111111] border border-[#E5E7EB] bg-white text-sm hover:bg-[#F3F4F6] transition-all"
                >
                  Previous
                </Link>
              )}
              {safePage < pageCount && (
                <Link
                  href={pageUrl(safePage + 1)}
                  className="px-3.5 py-2 rounded-xl text-[#111111] border border-[#E5E7EB] bg-white text-sm hover:bg-[#F3F4F6] transition-all"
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
