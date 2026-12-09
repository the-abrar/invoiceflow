import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { getInvoiceForOrg } from "@/app/dashboard/[orgSlug]/invoices/loader";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import Link from "next/link";
import {
  formatInvoiceNumber,
  formatMoney,
  displayStatus,
  formatBps,
  calcTotals,
  toDateInputValue,
  startOfTodayUTC,
} from "@/lib/money";
import { InvoiceTimeline } from "@/app/dashboard/[orgSlug]/invoices/invoice-timeline";
import { InvoiceActions } from "@/app/dashboard/[orgSlug]/invoices/invoice-actions";

interface PageProps {
  params: Promise<{ orgSlug: string; invoiceId: string }>;
}

interface TimelineEvent {
  id: string;
  type: string;
  actorUserId: string | null;
  meta: Record<string, unknown> | null;
  createdAt: Date;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Invoice - ${orgSlug} - InvoiceFlow` };
}

function daysOverdue(dueDate: Date, now: Date = new Date()): number {
  const diffMs = startOfTodayUTC(now).getTime() - dueDate.getTime();
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

export default async function InvoiceViewPage({ params }: PageProps) {
  const { orgSlug, invoiceId } = await params;
  const guard = await requirePermission(orgSlug, "invoice:read");
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.org.slug} />;
  }

  const orgId = guard.org.id;
  const isOwner = guard.role === "OWNER";
  const canWrite = guard.role === "OWNER" || guard.role === "MEMBER";

  const invoice = await getInvoiceForOrg(guard, invoiceId);
  if (!invoice) {
    notFound();
  }

  const billing = await db.organization.findUnique({
    where: { id: guard.org.id },
    select: { address: true, vatNumber: true },
  });
  const hasBillingDetails = Boolean(billing?.address || billing?.vatNumber);

  const rawEvents = (await tenantDb(orgId).invoiceEvent.findMany({
    where: { invoiceId },
    orderBy: { createdAt: "desc" },
  })) as TimelineEvent[];

  const actorIds = Array.from(
    new Set(rawEvents.map((e) => e.actorUserId).filter((id): id is string => typeof id === "string"))
  );
  const actors =
    actorIds.length > 0
      ? (await db.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true },
        }))
      : [];
  const actorMap: Record<string, string> = {};
  for (const a of actors) {
    actorMap[a.id] = a.name ?? "You";
  }

  const totals = calcTotals(
    (invoice.items ?? []) as { quantity: number; unitAmount: number }[],
    invoice.vatBps
  );
  const statusLabel = displayStatus({ status: invoice.status, dueDate: invoice.dueDate });
  const overdue = statusLabel === "OVERDUE";
  const overdueDays = overdue ? daysOverdue(invoice.dueDate) : 0;
  const currency = invoice.currency as "GBP" | "USD" | "EUR";

  const canSend = canWrite && invoice.status === "DRAFT";
  const canMarkPaid = canWrite && invoice.status === "SENT";
  const canRevert = isOwner && invoice.status === "PAID";
  const canResend = canWrite && invoice.status === "SENT";
  const canEditDelete = invoice.status === "DRAFT" && canWrite;

  return (
    <div className="min-h-screen">
      <PageHeader
        title={`Invoice ${formatInvoiceNumber(invoice.number)}`}
        subtitle={`${invoice.client?.name ?? "Unknown client"} • ${statusLabel}`}
      />
      <Link
        href={`/dashboard/${orgSlug}/invoices`}
        className="mb-4 inline-flex items-center gap-2 text-[#16A34A] hover:underline"
      >
        <span>←</span> Back to invoices
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-6">
        <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
          <p className="text-sm text-[#6B7280]">Status</p>
          <div className="flex items-center gap-2">
            <span className={`text-lg font-bold text-[#111111]`}>{statusLabel}</span>
            {overdue && (
              <span className="text-[#D97706] text-sm font-bold">({overdueDays} days overdue)</span>
            )}
          </div>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
          <p className="text-sm text-[#6B7280]">Currency</p>
          <p className="text-lg font-bold text-[#111111]">{invoice.currency}</p>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-5">
          <p className="text-sm text-[#6B7280]">VAT rate</p>
          <p className="text-lg font-bold text-[#111111]">{formatBps(invoice.vatBps)}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          {overdue && (
            <div className="bg-[#D97706]/10 border border-[#D97706]/30 text-[#9A3412] rounded-xl p-4 mb-2">
              <p className="text-sm font-medium mb-1">This invoice is overdue.</p>
              <p className="text-sm">
                It was sent on{" "}
                {invoice.sentAt ? new Date(invoice.sentAt).toLocaleDateString() : "an unknown date"}
                and the due date has passed. Mark it as paid or resend the email.
              </p>
            </div>
          )}
          <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111111]">Line items</h2>
                <p className="text-sm text-[#6B7280]">
                  {invoice.items.length} line item{invoice.items.length === 1 ? "" : "s"}
                </p>
              </div>
              {canEditDelete && (
                <Link
                  href={`/dashboard/${orgSlug}/invoices/${invoice.id}/edit`}
                  className="text-[#16A34A] hover:underline text-sm font-medium"
                >
                  Edit invoice
                </Link>
              )}
            </div>
            <div className="min-w-0 overflow-x-auto">
              <table className="w-full text-left text-sm text-[#111111]">
                <thead>
                  <tr className="bg-[#F3F4F6] border-b border-[#F3F4F6]">
                    <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">
                      Description
                    </th>
                    <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium text-right">
                      Qty
                    </th>
                    <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium text-right">
                      Unit price
                    </th>
                    <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium text-right">
                      Line total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invoice.items.map((item) => (
                    <tr key={item.id} className="border-b border-[#F3F4F6] hover:bg-[#F9FAFB] transition-colors">
                      <td className="px-4 py-3">{item.description}</td>
                      <td className="px-4 py-3 text-right">{item.quantity}</td>
                      <td className="px-4 py-3 text-right">
                        {formatMoney(item.unitAmount, currency)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatMoney(item.quantity * item.unitAmount, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#111111]">Invoice details</h2>
                <p className="text-sm text-[#6B7280]">
                  {invoice.client?.name ?? "Unknown client"}{invoice.client?.email ? ` (${invoice.client.email})` : ""}
                </p>
              </div>
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <dt className="text-[#6B7280]">Invoice number</dt>
              <dd className="text-[#111111] font-medium">{formatInvoiceNumber(invoice.number)}</dd>
              <dt className="text-[#6B7280]">Issue date</dt>
              <dd className="text-[#111111]">{new Date(invoice.issueDate).toLocaleDateString()}</dd>
              <dt className="text-[#6B7280]">Due date</dt>
              <dd className="text-[#111111]">{new Date(invoice.dueDate).toLocaleDateString()}</dd>
              {invoice.sentAt && (
                <>
                  <dt className="text-[#6B7280]">Sent at</dt>
                  <dd className="text-[#111111]">{new Date(invoice.sentAt).toLocaleDateString()}</dd>
                </>
              )}
              {invoice.paidAt && (
                <>
                  <dt className="text-[#6B7280]">Paid at</dt>
                  <dd className="text-[#111111]">{new Date(invoice.paidAt).toLocaleDateString()}</dd>
                </>
              )}
              <dt className="text-[#6B7280]">Emailed</dt>
              <dd className="text-[#111111]">{invoice.emailCount} time{invoice.emailCount === 1 ? "" : "s"}</dd>
              <dt className="text-[#6B7280]">Subtotal</dt>
              <dd className="text-right font-medium text-[#111111]">{formatMoney(totals.subtotal, currency)}</dd>
              <dt className="text-[#6B7280]">VAT ({formatBps(invoice.vatBps)})</dt>
              <dd className="text-right font-medium text-[#111111]">{formatMoney(totals.vat, currency)}</dd>
              <dt className="text-[#6B7280]">Total</dt>
              <dd className="text-right font-bold text-[#111111]">{formatMoney(totals.total, currency)}</dd>
              {invoice.paymentNote && (
                <>
                  <dt className="text-[#6B7280]">Payment note</dt>
                  <dd className="text-[#111111] whitespace-pre-line">{invoice.paymentNote}</dd>
                </>
              )}
              {invoice.notes && (
                <>
                  <dt className="text-[#6B7280]">Notes</dt>
                  <dd className="text-[#111111] whitespace-pre-line">{invoice.notes}</dd>
                </>
              )}
            </dl>

            <InvoiceActions
              orgSlug={orgSlug}
              invoiceId={invoice.id}
              publicId={invoice.publicId}
              clientName={invoice.client?.name ?? "Unknown client"}
              clientEmail={invoice.client?.email ?? ""}
              invoiceNumber={formatInvoiceNumber(invoice.number)}
              total={formatMoney(totals.total, currency)}
              dueDate={new Date(invoice.dueDate).toLocaleDateString()}
              issueDate={toDateInputValue(invoice.issueDate)}
              todayInputValue={toDateInputValue(startOfTodayUTC())}
              isOwner={isOwner}
              canSend={canSend}
              canMarkPaid={canMarkPaid}
              canRevert={canRevert}
              canResend={canResend}
              canEditDelete={canEditDelete}
              downloadPdfUrl={`/dashboard/${orgSlug}/invoices/${invoice.id}/pdf`}
              openPdfUrl={`/dashboard/${orgSlug}/invoices/${invoice.id}/pdf?inline=1`}
              hasBillingDetails={hasBillingDetails}
            />
          </div>

          <InvoiceTimeline events={rawEvents} actorMap={actorMap} />
        </div>
      </div>
    </div>
  );
}
