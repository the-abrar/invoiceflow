import { notFound } from "next/navigation";
import { requireOrgPage } from "@/lib/tenant";
import { getClientForOrg } from "@/app/dashboard/[orgSlug]/clients/loader";
import { ClientForm } from "@/app/dashboard/[orgSlug]/clients/client-form";
import { ClientDeleteTrigger } from "@/app/dashboard/[orgSlug]/clients/client-delete-dialog";
import { updateClientAction, type ClientActionState } from "@/app/dashboard/[orgSlug]/clients/actions";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import Link from "next/link";

interface PageProps {
  params: Promise<{ orgSlug: string; clientId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug, clientId } = await params;
  return { title: `Client - ${clientId} - ${orgSlug} - InvoiceFlow` };
}

export default async function ClientDetailPage({ params }: PageProps) {
  const { orgSlug, clientId } = await params;
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const client = await getClientForOrg(guard.ctx, clientId);
  if (!client) {
    notFound();
  }

  const isOwner = guard.ctx.role === "OWNER";
  const formKey = `edit-client-form-${client.id}-${client.updatedAt.getTime()}`;

  const action = (_prevState: ClientActionState | null, formData: FormData) =>
    updateClientAction(orgSlug, clientId, _prevState, formData);

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader title={client.name} subtitle={client.email} />
      <Link
        href={`/dashboard/${orgSlug}/clients`}
        className="mb-4 inline-flex items-center gap-2 text-blue-600 hover:underline"
      >
        <span>←</span> Back to clients
      </Link>

      <div className="bg-white p-6 rounded-lg border border-gray-100 shadow-sm mb-6">
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3">
            <dt className="text-sm text-gray-500">Name</dt>
            <dd className="text-sm text-gray-800">{client.name}</dd>
            <dt className="text-sm text-gray-500">Email</dt>
            <dd className="text-sm text-gray-800">{client.email}</dd>
            <dt className="text-sm text-gray-500">Phone</dt>
            <dd className="text-sm text-gray-800">{client.phone ?? "—"}</dd>
            <dt className="text-sm text-gray-500">VAT number</dt>
            <dd className="text-sm text-gray-800">{client.vatNumber ?? "—"}</dd>
            <dt className="text-sm text-gray-500">Address</dt>
            <dd className="text-sm text-gray-800">{client.address ?? "—"}</dd>
            <dt className="text-sm text-gray-500">Notes</dt>
            <dd className="text-sm text-gray-800">{client.notes ?? "—"}</dd>
            <dt className="text-sm text-gray-500">Created</dt>
            <dd className="text-sm text-gray-800">{new Date(client.createdAt).toLocaleDateString()}</dd>
            <dt className="text-sm text-gray-500">Invoices</dt>
            <dd className="text-sm text-gray-800">
              {client.invoiceCount}{" "}
              <span className="text-gray-400 text-xs">(invoices arrive on Day 7)</span>
            </dd>
          </dl>
        </div>

        <ClientForm key={formKey} mode="edit" client={client} action={action} />

        {isOwner && (
          <div className="mt-6 bg-white p-6 rounded-lg border border-gray-100 shadow-sm">
            <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider mb-4">Danger zone</h3>
            <p className="text-sm text-gray-500 mb-4">Deleting a client removes it from this organization.</p>
            <ClientDeleteTrigger orgSlug={orgSlug} clientId={client.id} clientName={client.name} />
          </div>
        )}
    </div>
  );
}
