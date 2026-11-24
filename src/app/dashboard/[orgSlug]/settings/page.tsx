import { requireOrgPage } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { OrgNameForm } from "./org-name-form";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Organization Settings - ${orgSlug} - InvoiceFlow` };
}

export default async function SettingsPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const { org, role } = guard.ctx;
  const isOwner = role === "OWNER";

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader title="Organization Settings" subtitle="Manage your organization details" />
      <div className="space-y-3">
        <div className="flex items-center gap-4">
          <span className="w-24 text-sm text-gray-500">Name</span>
          <OrgNameForm orgSlug={orgSlug} isOwner={isOwner} defaultName={org.name} />
        </div>
        <div className="flex items-center gap-4">
          <span className="w-24 text-sm text-gray-500">Slug</span>
          <span className="text-sm text-gray-800 font-mono">{org.slug}</span>
          <p className="text-xs text-gray-500">The slug never changes.</p>
        </div>
        <div className="flex items-center gap-4">
          <span className="w-24 text-sm text-gray-500">Your role</span>
          <span className="text-sm text-gray-800">{role}</span>
        </div>
        {!isOwner && (
          <p className="mt-4 text-xs text-gray-500">Only owners can edit the organization name.</p>
        )}
      </div>
    </div>
  );
}
