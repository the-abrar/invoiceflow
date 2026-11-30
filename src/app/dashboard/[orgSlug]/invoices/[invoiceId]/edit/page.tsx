import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { getInvoiceForOrg } from "@/app/dashboard/[orgSlug]/invoices/loader";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import Link from "next/link";
import { InvoiceForm } from "@/app/dashboard/[orgSlug]/invoices/invoice-form";
import { formatInvoiceNumber, toDateInputValue, type Currency } from "@/lib/money";

interface PageProps {
  params: Promise<{ orgSlug: string; invoiceId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Edit Invoice - ${orgSlug} - InvoiceFlow` };
}

export default async function EditInvoicePage({ params }: PageProps) {
  const { orgSlug, invoiceId } = await params;
  const guard = await requirePermission(orgSlug, "invoice:write");
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.org.slug} />;
  }

  const orgId = guard.org.id;
  const invoice = await getInvoiceForOrg(guard, invoiceId);
  if (!invoice) {
    notFound();
  }
  if (invoice.status !== "DRAFT") {
    redirect(`/dashboard/${orgSlug}/invoices/${invoice.id}`);
  }

  const [clients, org] = await Promise.all([
    (tenantDb(orgId).client.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    })) as Promise<{ id: string; name: string }[]>,
    db.organization.findUnique({ where: { id: orgId }, select: { defaultCurrency: true } }),
  ]);

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader
        title={`Edit ${formatInvoiceNumber(invoice.number)}`}
        subtitle="Only draft invoices can be edited"
      />
      <Link
        href={`/dashboard/${orgSlug}/invoices/${invoice.id}`}
        className="mb-4 inline-flex items-center gap-2 text-blue-600 hover:underline"
      >
        <span>←</span> Back to invoice
      </Link>
      <InvoiceForm
        mode="edit"
        orgSlug={orgSlug}
        clients={clients}
        defaultCurrency={(org?.defaultCurrency ?? "GBP") as "GBP" | "USD" | "EUR"}
        todayInputValue={toDateInputValue(invoice.issueDate)}
        invoice={{
          ...invoice,
          currency: invoice.currency as Currency,
        }}
      />
    </div>
  );
}
