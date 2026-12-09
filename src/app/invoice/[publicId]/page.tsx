// src/app/invoice/[publicId]/page.tsx
// Public (no-login) invoice page. Displays invoice details, line items, total,
// and a Pay now button (via Stripe Checkout mode: payment) when the invoice is
// payable. Falls back to a "paid" state once the webhook marks it PAID.
// No auth guard: the publicId capability token IS the authorization.

import { db } from "@/lib/db";
import { calcTotals } from "@/lib/money";
import { notFound } from "next/navigation";
import { isValidPublicId, toPublicInvoiceView } from "@/lib/public-invoice";
import { PaymentStatusPoller } from "@/components/PaymentStatusPoller";
import type { Metadata } from "next";

interface InvoicePublicPageProps {
  params: Promise<{ publicId: string }>;
}

export async function generateMetadata({ params }: InvoicePublicPageProps): Promise<Metadata> {
  const { publicId } = await params;
  return {
    title: `Invoice ${publicId} - InvoiceFlow`,
    robots: { index: false, follow: false },
  };
}

export default async function InvoicePublicPage({
  params,
}: InvoicePublicPageProps) {
  const { publicId } = await params;

  if (!isValidPublicId(publicId)) {
    notFound();
  }

  // Raw db (not tenantDb): public page is unauthenticated, no org guard.
  // publicId is unique across all orgs so scoping by it is sufficient.
  const invoice = await db.invoice.findUnique({
    where: { publicId },
    select: {
      id: true,
      orgId: true,
      number: true,
      status: true,
      currency: true,
      vatBps: true,
      issueDate: true,
      dueDate: true,
      paidAt: true,
      paymentNote: true,
      items: {
        select: {
          description: true,
          quantity: true,
          unitAmount: true,
          position: true,
        },
        orderBy: { position: "asc" },
      },
      client: {
        select: { name: true },
      },
      org: {
        select: { name: true },
      },
    },
  });

  if (!invoice) {
    notFound();
  }

  const totals = calcTotals(
    invoice.items.map((i) => ({ quantity: i.quantity, unitAmount: i.unitAmount })),
    invoice.vatBps,
  );

  const view = toPublicInvoiceView({
    publicId,
    invoice: {
      number: invoice.number,
      status: invoice.status,
      currency: invoice.currency,
      vatBps: invoice.vatBps,
      issueDate: invoice.issueDate,
      dueDate: invoice.dueDate,
      paidAt: invoice.paidAt,
      paymentNote: invoice.paymentNote,
      total: totals.total,
      vat: totals.vat,
      subtotal: totals.subtotal,
      items: invoice.items.map((i) => ({
        description: i.description,
        quantity: i.quantity,
        unitAmount: i.unitAmount,
        position: i.position,
      })),
      client: { name: invoice.client.name },
      org: { name: invoice.org.name },
    },
  });

  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6">
      <div className="flex justify-between items-start mb-6">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#111111]">Invoice {view.invoiceNumber}</h1>
          <p className="text-[#6B7280]">{view.sellerName}</p>
        </div>
        <div className="text-right">
          <span className={`px-2.5 py-0.5 rounded-xl text-xs font-medium border ${
            view.status === "PAID"
              ? "bg-[#DCFCE7] text-[#166534] border-[#86EFAC]"
              : view.status === "SENT"
                ? "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]"
                : "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]"
          }`}>
            {view.status}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6 mb-6">
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
          <p className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider mb-1">Bill to</p>
          <p className="text-[#111111]">{view.clientName}</p>
        </div>
        <div className="rounded-xl border border-[#E5E7EB] bg-white p-4 text-right">
          <p className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider mb-1">Total</p>
          <p className="font-display text-lg font-bold text-[#111111]">{view.total}</p>
        </div>
      </div>

      <div className="mb-6">
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full border-collapse text-left" aria-label="Invoice line items">
            <thead>
              <tr className="bg-black/[0.025] border-b border-black/5">
                <th scope="col" className="pb-3 text-xs font-semibold text-[#52525B] uppercase">Description</th>
                <th scope="col" className="pb-3 text-xs font-semibold text-[#52525B] uppercase text-right">Qty</th>
                <th scope="col" className="pb-3 text-xs font-semibold text-[#52525B] uppercase text-right">Unit</th>
                <th scope="col" className="pb-3 text-xs font-semibold text-[#52525B] uppercase text-right">Amount</th>
              </tr>
            </thead>
          <tbody>
            {view.lines.map((line) => (
              <tr key={line.description} className="border-b border-black/5">
                <td className="py-3 text-[#0F0F0F]">{line.description}</td>
                <td className="py-3 text-[#52525B] text-right">{line.quantity}</td>
                <td className="py-3 text-[#52525B] text-right">{line.unitAmount}</td>
                <td className="py-3 text-[#52525B] text-right">{line.lineTotal}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {view.status === "PAID" && (
        <div className="p-4 rounded-xl bg-[#8BA66B]/10 border border-[#8BA66B]/30 text-[#3F5726] text-sm">
          Invoice paid {view.paidAt ? `on ${new Date(view.paidAt).toLocaleDateString()}` : ""}
          {view.paymentNote ? ` &mdash; ${view.paymentNote}` : ""}.
        </div>
      )}

      {view.status !== "PAID" && (
        <div className="mt-6">
          <PaymentStatusPoller publicId={publicId} status={view.status} />
        </div>
      )}

      <div className="mt-6 pt-6 border-t border-white/60 text-xs text-[#52525B]">
        Download PDF:
        <a
          href={`/invoice/${publicId}/pdf`}
          className="text-[#8BA66B] hover:text-[#7A965A] font-medium"
        >
          Invoice PDF
        </a>
      </div>
    </div>
  );
}
