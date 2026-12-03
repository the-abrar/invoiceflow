import { requirePermission } from "@/lib/tenant";
import { tenantDb } from "@/lib/tenant-db";
import { db } from "@/lib/db";
import { getUsage } from "@/lib/plan-limits";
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
  const role = guard.role;
  const plan = guard.org.plan as "FREE" | "PRO";
  const now = new Date();

  const [clients, org, usage] = await Promise.all([
    (tenantDb(orgId).client.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    })) as Promise<{ id: string; name: string }[]>,
    db.organization.findUnique({ where: { id: orgId }, select: { defaultCurrency: true } }),
    getUsage({ orgId, plan, now }),
  ]);

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader
        title="New invoice"
        subtitle="Create a draft invoice for a client in this organization"
      />
      {plan === "FREE" && !usage.allowed && (
        <div className="mb-4 bg-amber-50 border border-amber-200 text-amber-800 rounded-md p-3 text-sm">
          You&apos;ve used {usage.used} of {usage.limit} invoices this month. The limit resets on the first day of the next
          month.
        </div>
      )}
      <InvoiceForm
        mode="create"
        orgSlug={orgSlug}
        clients={clients.map((c) => ({ id: c.id, name: c.name }))}
        defaultCurrency={(org?.defaultCurrency ?? "GBP") as "GBP" | "USD" | "EUR"}
        todayInputValue={toDateInputValue(startOfTodayUTC())}
        usage={usage}
        role={role}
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
