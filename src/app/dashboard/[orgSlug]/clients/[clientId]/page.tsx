import { notFound } from "next/navigation";
import { requireOrgPage } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { getClientForOrg } from "@/app/dashboard/[orgSlug]/clients/loader";
import { ClientForm } from "@/app/dashboard/[orgSlug]/clients/client-form";
import { ClientDeleteTrigger } from "@/app/dashboard/[orgSlug]/clients/client-delete-dialog";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import Link from "next/link";
import { formatInvoiceNumber, formatMoney, displayStatus, calcTotals } from "@/lib/money";

interface PageProps {
  params: Promise<{ orgSlug: string; clientId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug, clientId } = await params;
  return { title: `Client - ${clientId} - ${orgSlug} - InvoiceFlow` };
}

function statusBadge(status: string) {
  const variant =
    status === "OVERDUE"
      ? "bg-[#D97706]/20 text-[#9A3412] border-[#D97706]/30"
      : status === "SENT"
        ? "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]"
      : status === "PAID"
        ? "bg-[#DCFCE7] text-[#166534] border-[#86EFAC]"
        : "bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]";
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl text-xs font-medium border ${variant}`}>
      {status}
    </span>
  );
}

export default async function ClientDetailPage({ params }: PageProps) {
  const { orgSlug, clientId } = await params;
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const client = await getClientForOrg(guard.ctx, clientId);
  if (!client) {
    notFound();
  }

  const isOwner = guard.ctx.role === "OWNER";
  const formKey = `edit-client-form-${client.id}-${client.updatedAt.getTime()}`;

  const recentInvoices = (await tenantDb(guard.ctx.org.id).invoice.findMany({
    where: { clientId },
    orderBy: { number: "desc" },
    take: 5,
    select: {
      id: true,
      number: true,
      status: true,
      dueDate: true,
      currency: true,
      vatBps: true,
      items: { select: { quantity: true, unitAmount: true } },
    },
  })) as {
    id: string;
    number: number;
    status: string;
    dueDate: Date;
    currency: string;
    vatBps: number;
    items: { quantity: number; unitAmount: number }[];
  }[];

  return (
    <div className="min-h-screen">
      <PageHeader title={client.name} subtitle={client.email} />
      <Link
        href={`/dashboard/${orgSlug}/clients`}
        className="mb-4 inline-flex items-center gap-2 text-[#16A34A] hover:underline"
      >
        <span>←</span> Back to clients
      </Link>

      <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6 mb-6">
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
          <dt className="text-sm text-[#6B7280]">Name</dt>
          <dd className="text-sm text-[#111111]">{client.name}</dd>
          <dt className="text-sm text-[#6B7280]">Email</dt>
          <dd className="text-sm text-[#111111]">{client.email}</dd>
          <dt className="text-sm text-[#6B7280]">Phone</dt>
          <dd className="text-sm text-[#111111]">{client.phone ?? "—"}</dd>
          <dt className="text-sm text-[#6B7280]">VAT number</dt>
          <dd className="text-sm text-[#111111]">{client.vatNumber ?? "—"}</dd>
          <dt className="text-sm text-[#6B7280]">Address</dt>
          <dd className="text-sm text-[#111111]">{client.address ?? "—"}</dd>
          <dt className="text-sm text-[#6B7280]">Notes</dt>
          <dd className="text-sm text-[#111111]">{client.notes ?? "—"}</dd>
          <dt className="text-sm text-[#6B7280]">Created</dt>
          <dd className="text-sm text-[#111111]">{new Date(client.createdAt).toLocaleDateString()}</dd>
          <dt className="text-sm text-[#6B7280]">Invoices</dt>
          <dd className="text-sm text-[#111111]">{client.invoiceCount}</dd>
        </dl>
      </div>

      {recentInvoices.length > 0 && (
        <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6 mb-6">
          <h3 className="font-display text-sm font-bold text-[#111111] uppercase tracking-wider mb-4">Recent invoices</h3>
          <table className="w-full text-left text-sm text-[#111111] border-collapse">
            <thead>
              <tr className="bg-[#F3F4F6] border-b border-[#F3F4F6]">
                <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Number</th>
                <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Status</th>
                <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Due date</th>
                <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {recentInvoices.map((invoice) => {
                const totals = calcTotals(invoice.items, invoice.vatBps);
                const statusLabel = displayStatus({ status: invoice.status, dueDate: invoice.dueDate });
                return (
                  <tr key={invoice.id} className="border-b border-[#F3F4F6] hover:bg-[#F9FAFB] transition-colors">
                    <td className="px-4 py-3">
                      <Link href={`/dashboard/${orgSlug}/invoices/${invoice.id}`} className="text-[#16A34A] hover:underline">
                        {formatInvoiceNumber(invoice.number)}
                      </Link>
                    </td>
                    <td className="px-4 py-3">{statusBadge(statusLabel)}</td>
                    <td className="px-4 py-3">{new Date(invoice.dueDate).toLocaleDateString()}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{formatMoney(totals.total, invoice.currency as "GBP" | "USD" | "EUR")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ClientForm key={formKey} mode="edit" orgSlug={orgSlug} clientId={clientId} client={client} />

      {isOwner && (
        <div className="mt-6 rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6">
          <h3 className="font-display text-sm font-bold text-[#111111] uppercase tracking-wider mb-4">Danger zone</h3>
          <p className="text-sm text-[#6B7280] mb-4">Deleting a client removes it from this organization.</p>
          <ClientDeleteTrigger orgSlug={orgSlug} clientId={client.id} clientName={client.name} />
        </div>
      )}
    </div>
  );
}
