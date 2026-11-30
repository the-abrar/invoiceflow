import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/tenant";
import { getInvoiceForOrg } from "@/app/dashboard/[orgSlug]/invoices/loader";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import Link from "next/link";
import { InvoiceDeleteDialog } from "@/app/dashboard/[orgSlug]/invoices/invoice-delete-dialog";
import { formatInvoiceNumber, formatMoney, displayStatus, formatBps, calcTotals } from "@/lib/money";

interface PageProps {
  params: Promise<{ orgSlug: string; invoiceId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Invoice - ${orgSlug} - InvoiceFlow` };
}

export default async function InvoiceViewPage({ params }: PageProps) {
  const { orgSlug, invoiceId } = await params;
  const guard = await requirePermission(orgSlug, "invoice:read");
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.org.slug} />;
  }

  const invoice = await getInvoiceForOrg(guard, invoiceId);
  if (!invoice) {
    notFound();
  }

  const totals = calcTotals(
    (invoice.items ?? []) as { quantity: number; unitAmount: number }[],
    invoice.vatBps
  );
  const statusLabel = displayStatus({ status: invoice.status, dueDate: invoice.dueDate });
  const isOwner = guard.role === "OWNER";
  const canWrite = guard.role === "OWNER" || guard.role === "MEMBER";

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader
        title={`Invoice ${formatInvoiceNumber(invoice.number)}`}
        subtitle={`${invoice.client?.name ?? "Unknown client"} • ${invoice.status}`}
      />
      <Link
        href={`/dashboard/${orgSlug}/invoices`}
        className="mb-4 inline-flex items-center gap-2 text-blue-600 hover:underline"
      >
        <span>←</span> Back to invoices
      </Link>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-6">
        <div className="bg-white p-5 rounded-lg border border-gray-100 shadow-sm">
          <p className="text-sm text-gray-500">Status</p>
          <p className="text-lg font-bold text-gray-800">{statusLabel}</p>
        </div>
        <div className="bg-white p-5 rounded-lg border border-gray-100 shadow-sm">
          <p className="text-sm text-gray-500">Currency</p>
          <p className="text-lg font-bold text-gray-800">{invoice.currency}</p>
        </div>
        <div className="bg-white p-5 rounded-lg border border-gray-100 shadow-sm">
          <p className="text-sm text-gray-500">VAT rate</p>
          <p className="text-lg font-bold text-gray-800">{formatBps(invoice.vatBps)}</p>
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg border border-gray-100 shadow-sm mb-6">
        <div className="flex justify-between items-start mb-4">
          <div>
            <h2 className="text-lg font-bold text-gray-800">Line items</h2>
            <p className="text-sm text-gray-500">{invoice.items.length} line item{invoice.items.length === 1 ? "" : "s"}</p>
          </div>
          {invoice.status === "DRAFT" && canWrite && (
            <Link
              href={`/dashboard/${orgSlug}/invoices/${invoice.id}/edit`}
              className="text-blue-600 hover:underline text-sm font-medium"
            >
              Edit invoice
            </Link>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm text-gray-700">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200">
                <th scope="col" className="px-4 py-3 text-gray-600 font-medium">Description</th>
                <th scope="col" className="px-4 py-3 text-gray-600 font-medium text-right">Qty</th>
                <th scope="col" className="px-4 py-3 text-gray-600 font-medium text-right">Unit price</th>
                <th scope="col" className="px-4 py-3 text-gray-600 font-medium text-right">Line total</th>
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((item) => (
                <tr key={item.id} className="bg-white border-b border-gray-100">
                  <td className="px-4 py-3">{item.description}</td>
                  <td className="px-4 py-3 text-right">{item.quantity}</td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatMoney(item.unitAmount, invoice.currency as "GBP" | "USD" | "EUR")}
                  </td>
                  <td className="px-4 py-3 text-right font-mono">
                    {formatMoney(item.quantity * item.unitAmount, invoice.currency as "GBP" | "USD" | "EUR")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg border border-gray-100 shadow-sm">
        <div className="flex justify-between items-start mb-4">
          <div>
            <h2 className="text-lg font-bold text-gray-800">Invoice details</h2>
            <p className="text-sm text-gray-500">
              {invoice.client?.name ?? "Unknown client"}{invoice.client?.email ? ` (${invoice.client.email})` : ""}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <dt className="text-gray-500">Invoice number</dt>
          <dd className="text-gray-800 font-medium">{formatInvoiceNumber(invoice.number)}</dd>
          <dt className="text-gray-500">Issue date</dt>
          <dd className="text-gray-800">{new Date(invoice.issueDate).toLocaleDateString()}</dd>
          <dt className="text-gray-500">Due date</dt>
          <dd className="text-gray-800">{new Date(invoice.dueDate).toLocaleDateString()}</dd>
          {invoice.paidAt && (
            <>
              <dt className="text-gray-500">Paid at</dt>
              <dd className="text-gray-800">{new Date(invoice.paidAt).toLocaleDateString()}</dd>
            </>
          )}
          <dt className="text-gray-500">Subtotal</dt>
          <dd className="text-right font-medium">{formatMoney(totals.subtotal, invoice.currency as "GBP" | "USD" | "EUR")}</dd>
          <dt className="text-gray-500">VAT ({formatBps(invoice.vatBps)})</dt>
          <dd className="text-right font-medium">{formatMoney(totals.vat, invoice.currency as "GBP" | "USD" | "EUR")}</dd>
          <dt className="text-gray-500">Total</dt>
          <dd className="text-right font-bold">{formatMoney(totals.total, invoice.currency as "GBP" | "USD" | "EUR")}</dd>
          {invoice.notes && (
            <>
              <dt className="text-gray-500">Notes</dt>
              <dd className="text-gray-800 whitespace-pre-line">{invoice.notes}</dd>
            </>
          )}
        </dl>

        {invoice.status === "DRAFT" && isOwner && (
          <div className="mt-6 pt-6 border-t border-gray-100">
            <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider mb-4">Danger zone</h3>
            <p className="text-sm text-gray-500 mb-4">Deleting a draft invoice removes it from this organization.</p>
            <InvoiceDeleteDialog
              orgSlug={orgSlug}
              invoiceId={invoice.id}
              invoiceNumber={formatInvoiceNumber(invoice.number)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
