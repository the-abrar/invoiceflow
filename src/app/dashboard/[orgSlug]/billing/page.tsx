import { requireOrgPage } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";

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
    <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100">
      <h2 className="text-lg font-bold text-gray-800 mb-4">Billing</h2>
      <p className="text-gray-500 text-sm">Billing coming on Day 10</p>
    </div>
  );
}
