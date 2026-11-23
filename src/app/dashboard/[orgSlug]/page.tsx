import { auth } from "@/lib/auth";
import { notFound } from "next/navigation";
import { getOrgMembership } from "@/lib/tenant";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export default async function OverviewPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const session = await auth();

  if (!session?.user) {
    return null;
  }

  const membership = await getOrgMembership(session.user.id, orgSlug);
  if (!membership) {
    notFound();
  }

  return (
    <>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-800">Overview</h1>
          <p className="text-sm text-gray-500">
            Organization: <span className="font-medium">{membership.org.name}</span>
          </p>
        </div>
        <div className={`px-4 py-2 rounded-md text-xs font-medium uppercase tracking-wider ${
          membership.role === "OWNER" ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-700"
        }`}>
          role: {membership.role}
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Dashboard KPIs</h2>
        <p className="text-gray-500 text-sm">Dashboard KPIs coming on Day 13</p>
      </div>
    </>
  );
}
