import { requireOrgPage } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export default async function BillingPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requireOrgPage(orgSlug, "OWNER");
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader title="Billing" subtitle="Billing coming on Day 10" />
    </div>
  );
}
