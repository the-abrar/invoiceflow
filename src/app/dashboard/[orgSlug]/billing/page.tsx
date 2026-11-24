import { requirePermission } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Billing - ${orgSlug} - InvoiceFlow` };
}

export default async function BillingPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requirePermission(orgSlug, "billing:manage");
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.org.slug} />;
  }

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader title="Billing" subtitle="Billing arrives on Day 10" />
      <EmptyState title="Billing arrives on Day 10" description="Stripe checkout, customer portal and webhooks coming soon." />
    </div>
  );
}
