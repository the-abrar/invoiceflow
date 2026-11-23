import { auth } from "@/lib/auth";
import { notFound } from "next/navigation";
import { getOrgMembership } from "@/lib/tenant";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export default async function SettingsPage({ params }: PageProps) {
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
    <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100">
      <h2 className="text-lg font-bold text-gray-800 mb-4">Organization Settings</h2>
      <div className="space-y-3">
        <div className="flex items-center gap-4">
          <span className="w-24 text-sm text-gray-500">Name</span>
          <span className="text-sm text-gray-800">{membership.org.name}</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="w-24 text-sm text-gray-500">Slug</span>
          <span className="text-sm text-gray-800 font-mono">{membership.org.slug}</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="w-24 text-sm text-gray-500">Your role</span>
          <span className="text-sm text-gray-800">{membership.role}</span>
        </div>
      </div>
      <p className="mt-6 text-xs text-gray-500">Organization settings coming on Day 11</p>
    </div>
  );
}
