import { requireOrgPage } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import Link from "next/link";
import { SubmitButton } from "@/components/SubmitButton";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Invoices - ${orgSlug} - InvoiceFlow` };
}

export default async function InvoicesPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader title="Invoices" subtitle="Invoice management" />
      <EmptyState
        title="No invoices yet"
        description="Invoices arrive on Day 7"
        action={
          <Link href={`/dashboard/${orgSlug}/invoices/new`}>
            <SubmitButton>Create invoice</SubmitButton>
          </Link>
        }
      />
    </div>
  );
}
