import { requirePermission } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import Link from "next/link";
import { InvoiceForm } from "@/app/dashboard/[orgSlug]/invoices/invoice-form";
import { toDateInputValue, startOfTodayUTC } from "@/lib/money";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `New Invoice - ${orgSlug} - InvoiceFlow` };
}

export default async function NewInvoicePage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requirePermission(orgSlug, "invoice:write");
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.org.slug} />;
  }

  const orgId = guard.org.id;
  const [clients, org] = await Promise.all([
    (    tenantDb(orgId).client.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    })) as Promise<{ id: string; name: string }[]>,
    db.organization.findUnique({ where: { id: orgId }, select: { defaultCurrency: true } }),
  ]);

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader
        title="New invoice"
        subtitle="Create a draft invoice for a client in this organization"
      />
      <InvoiceForm
        mode="create"
        orgSlug={orgSlug}
        clients={clients}
        defaultCurrency={(org?.defaultCurrency ?? "GBP") as "GBP" | "USD" | "EUR"}
        todayInputValue={toDateInputValue(startOfTodayUTC())}
      />
      <Link
        href={`/dashboard/${orgSlug}/invoices`}
        className="mt-6 inline-flex items-center gap-2 text-blue-600 hover:underline"
      >
        <span>←</span> Back to invoices
      </Link>
    </div>
  );
}
