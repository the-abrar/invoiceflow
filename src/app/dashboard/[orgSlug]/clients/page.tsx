import { requirePermission } from "@/lib/tenant";
import { getClientsForOrg } from "@/app/dashboard/[orgSlug]/clients/loader";
import { ClientDeleteTrigger } from "@/app/dashboard/[orgSlug]/clients/client-delete-dialog";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { SubmitButton } from "@/components/SubmitButton";
import Link from "next/link";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
  searchParams: Promise<{
    q?: string;
    page?: string;
    sort?: string;
    dir?: string;
    created?: string;
    deleted?: string;
  }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Clients - ${orgSlug} - InvoiceFlow` };
}

export default async function ClientsPage({ params, searchParams }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requirePermission(orgSlug, "client:read");
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.org.slug} />;
  }

  const p = await searchParams;
  const rawQ = p.q ?? "";
  const rawPage = p.page ?? "1";
  const rawSort = p.sort ?? "name";
  const rawDir = p.dir ?? "asc";

  const q = rawQ.trim().slice(0, 100);
  const sort: "name" | "created" = rawSort === "created" ? "created" : "name";
  const dir: "asc" | "desc" = rawDir === "desc" ? "desc" : "asc";
  const pageNum = Math.max(1, parseInt(rawPage, 10) || 1);

  const flashCreated = p.created === "1";
  const flashDeleted = p.deleted === "1";

  const { clients, total, page: safePage, pageSize, pageCount } = await getClientsForOrg(guard, {
    q,
    page: pageNum,
    sort,
    dir,
  });

  const from = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(safePage * pageSize, total);
  const isOwner = guard.role === "OWNER";

  const toggleDir = (field: "name" | "created") =>
    sort === field && dir === "asc" ? ("desc" as const) : ("asc" as const);

  const pageUrl = (page: number, s: "name" | "created" = sort, d: "asc" | "desc" = dir): string => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    params.set("page", String(page));
    params.set("sort", s);
    params.set("dir", d);
    return `/dashboard/${orgSlug}/clients?${params.toString()}`;
  };

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader
        title="Clients"
        subtitle={`${total} client${total === 1 ? "" : "s"} in this organization`}
        right={
          <Link href={`/dashboard/${orgSlug}/clients/new`}>
            <SubmitButton>New client</SubmitButton>
          </Link>
        }
      />

      {flashCreated && (
        <div className="max-w-2xl mb-4 bg-green-50 border border-green-200 text-green-800 rounded-md p-3 text-sm">
          Client created.
        </div>
      )}
      {flashDeleted && (
        <div className="max-w-2xl mb-4 bg-green-50 border border-green-200 text-green-800 rounded-md p-3 text-sm">
          Client deleted.
        </div>
      )}

        <form method="GET" className="mb-4 flex flex-col md:flex-row gap-3" aria-label="Search clients">
          <label className="sr-only">Search by name or email</label>
          <input
            name="q"
            defaultValue={q}
            className="flex-1 px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:outline-none"
            aria-label="Search by name or email"
          />
          <button type="submit" className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors">
            Search
          </button>
          {q && (
            <Link href={pageUrl(1)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors">
              Clear search
            </Link>
          )}
        </form>

        {total === 0 ? (
          <div className="bg-white p-8 rounded-lg border border-gray-100 text-center">
            {q ? (
              <>
                <h3 className="text-lg font-semibold text-gray-800 mb-2">
                  No results for &quot;{q}&quot;
                </h3>
                <p className="text-gray-500 mb-4">Try a different search term.</p>
                <Link href={pageUrl(1)} className="text-blue-600 underline">
                  Clear search
                </Link>
                <br />
                <Link
                  href={`/dashboard/${orgSlug}/clients/new`}
                  className="mt-4 inline-flex items-center gap-2 text-blue-600 underline"
                >
                  <span>←</span> Create your first client
                </Link>
              </>
            ) : (
              <>
                <h3 className="text-lg font-semibold text-gray-800 mb-2">No clients yet</h3>
                <p className="text-gray-500 mb-4">
                  Start by adding a client to this organization.
                </p>
                <Link href={`/dashboard/${orgSlug}/clients/new`} className="mt-4 inline-block">
                  <SubmitButton>Create your first client</SubmitButton>
                </Link>
              </>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-gray-700">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-200">
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">
                    <Link
                      href={pageUrl(1, "name", toggleDir("name"))}
                      className="flex items-center gap-1 text-blue-600 hover:underline"
                      aria-sort={sort === "name" ? (dir === "asc" ? "ascending" : "descending") : undefined}
                    >
                      Name
                      {sort === "name" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                    </Link>
                  </th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">Email</th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">Phone</th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">Invoices</th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">
                    <Link
                      href={pageUrl(1, "created", toggleDir("created"))}
                      className="flex items-center gap-1 text-blue-600 hover:underline"
                      aria-sort={sort === "created" ? (dir === "asc" ? "ascending" : "descending") : undefined}
                    >
                      Created
                      {sort === "created" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                    </Link>
                  </th>
                  <th scope="col" className="px-4 py-3 text-gray-600 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((client) => (
                  <tr key={client.id} className="bg-white border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium">{client.name}</td>
                    <td className="px-4 py-3">{client.email}</td>
                    <td className="px-4 py-3">{client.phone ?? "—"}</td>
                    <td className="px-4 py-3">{client.invoiceCount}</td>
                    <td className="px-4 py-3 text-gray-500">{new Date(client.createdAt).toLocaleDateString()}</td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/dashboard/${orgSlug}/clients/${client.id}`}
                        className="text-blue-600 hover:underline text-sm"
                      >
                        Edit
                      </Link>
                      {isOwner && (
                        <ClientDeleteTrigger orgSlug={orgSlug} clientId={client.id} clientName={client.name} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-sm">
          <p className="text-gray-600">
            Showing {from}-{to} of {total}
          </p>
          <div className="flex gap-2">
            {safePage > 1 && (
              <Link
                href={pageUrl(safePage - 1)}
                className="px-3 py-1.5 border border-gray-300 rounded-md text-gray-600 hover:bg-gray-100 transition-colors"
              >
                Previous
              </Link>
            )}
            {safePage < pageCount && (
              <Link
                href={pageUrl(safePage + 1)}
                className="px-3 py-1.5 border border-gray-300 rounded-md text-gray-600 hover:bg-gray-100 transition-colors"
              >
                Next
              </Link>
            )}
          </div>
        </div>
    </div>
  );
}
