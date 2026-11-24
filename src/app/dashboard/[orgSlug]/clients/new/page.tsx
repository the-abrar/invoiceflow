import { requirePermission } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import Link from "next/link";
import { ClientForm } from "@/app/dashboard/[orgSlug]/clients/client-form";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `New Client - ${orgSlug} - InvoiceFlow` };
}

export default async function NewClientPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requirePermission(orgSlug, "client:write");
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.org.slug} />;
  }

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader title="New client" subtitle="Add a new client to this organization" />
      <ClientForm key="new-client-form" mode="create" orgSlug={orgSlug} client={null} />
      <Link
        href={`/dashboard/${orgSlug}/clients`}
        className="mt-6 inline-flex items-center gap-2 text-blue-600 hover:underline"
      >
        <span>←</span> Back to clients
      </Link>
    </div>
  );
}
