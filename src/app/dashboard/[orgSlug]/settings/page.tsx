import { requireOrgPage } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { db } from "@/lib/db";
import { OrgNameForm } from "./org-name-form";
import { OrgBillingForm } from "./org-billing-form";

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

  const billing = await db.organization.findUnique({
    where: { id: guard.ctx.org.id },
    select: { legalName: true, address: true, vatNumber: true, contactEmail: true, phone: true },
  });

  return (
    <div className="min-h-screen">
      <PageHeader title="Organization Settings" subtitle="Manage your organization details" />
      <div className="space-y-3">
        <div className="flex items-center gap-4">
          <span className="w-24 text-sm text-[#6B7280]">Name</span>
          <OrgNameForm orgSlug={orgSlug} isOwner={isOwner} defaultName={org.name} />
        </div>
        <div className="flex items-center gap-4">
          <span className="w-24 text-sm text-[#6B7280]">Slug</span>
          <span className="text-sm text-[#111111] font-mono">{org.slug}</span>
          <p className="text-xs text-[#6B7280]">The slug never changes.</p>
        </div>
        <div className="flex items-center gap-4">
          <span className="w-24 text-sm text-[#6B7280]">Your role</span>
          <span className="text-sm text-[#111111]">{role}</span>
        </div>
        {!isOwner && (
          <p className="mt-4 text-xs text-[#6B7280]">Only owners can edit the organization name.</p>
        )}
        <div className="mt-8 border-t border-[#E5E7EB] pt-6">
          <h2 className="font-display text-sm font-bold text-[#111111] uppercase tracking-wider mb-4">Business details</h2>
          <p className="text-sm text-[#6B7280] mb-4">
            Shown on invoices and receipts. Legal name, VAT number and contact details help your
            clients identify who the invoice is from.
          </p>
          <OrgBillingForm
            orgSlug={orgSlug}
            isOwner={isOwner}
            defaultLegalName={billing?.legalName ?? null}
            defaultAddress={billing?.address ?? null}
            defaultVatNumber={billing?.vatNumber ?? null}
            defaultContactEmail={billing?.contactEmail ?? null}
            defaultPhone={billing?.phone ?? null}
          />
          {!isOwner && (
            <p className="mt-4 text-xs text-[#6B7280]">Only owners can edit business details.</p>
          )}
        </div>
      </div>
    </div>
  );
}
