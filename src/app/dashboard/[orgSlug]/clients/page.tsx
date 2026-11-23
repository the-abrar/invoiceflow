import { requireOrgPage } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export default async function ClientsPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader title="Clients" subtitle="Client management" />
      <EmptyState
        title="No clients yet"
        description="Clients arrive on Day 6"
        action={
          <Link href={`/dashboard/${orgSlug}/clients/new`}>
            <SubmitButton>Add client</SubmitButton>
          </Link>
        }
      />
    </div>
  );
}
