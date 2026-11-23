import { requireOrgPage } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export default async function OverviewPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const { org, role } = guard.ctx;

  return (
    <>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-800">Overview</h1>
          <p className="text-sm text-gray-500">
            Organization: <span className="font-medium">{org.name}</span>
          </p>
        </div>
        <div className={`px-4 py-2 rounded-md text-xs font-medium uppercase tracking-wider ${
          role === "OWNER" ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-700"
        }`}>
          role: {role}
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Dashboard KPIs</h2>
        <p className="text-gray-500 text-sm">Dashboard KPIs coming on Day 13</p>
      </div>
    </>
  );
}
