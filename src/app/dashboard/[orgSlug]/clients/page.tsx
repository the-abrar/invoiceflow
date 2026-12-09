import { requirePermission } from "@/lib/tenant";
import { getClientsForOrg } from "@/app/dashboard/[orgSlug]/clients/loader";
import { ClientDeleteTrigger } from "@/app/dashboard/[orgSlug]/clients/client-delete-dialog";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/Button";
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
    <div className="min-h-screen">
      <PageHeader
        title="Clients"
        subtitle={`${total} client${total === 1 ? "" : "s"} in this organization`}
        right={
          <Link href={`/dashboard/${orgSlug}/clients/new`}>
            <Button variant="primary">New client</Button>
          </Link>
        }
      />

      {flashCreated && (
        <div className="max-w-2xl mb-4 rounded-xl bg-[#DCFCE7] border border-[#86EFAC] text-[#166534] p-3 text-sm">
          Client created.
        </div>
      )}
      {flashDeleted && (
        <div className="max-w-2xl mb-4 rounded-xl bg-[#DCFCE7] border border-[#86EFAC] text-[#166534] p-3 text-sm">
          Client deleted.
        </div>
      )}

      <form method="GET" className="mb-4 flex flex-col md:flex-row gap-3" aria-label="Search clients">
        <label className="sr-only">Search by name or email</label>
        <input
          name="q"
          defaultValue={q}
          className="w-full md:flex-1 min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all"
          aria-label="Search by name or email"
        />
        <Button variant="primary" type="submit">
          Search
        </Button>
        {q && (
          <Link href={pageUrl(1)} className="px-4 py-2 text-[#6B7280] rounded-xl border border-[#E5E7EB] bg-white text-sm hover:bg-[#F3F4F6] transition-all">
            Clear search
          </Link>
        )}
      </form>

      {total === 0 ? (
        <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-8 text-center">
          {q ? (
            <>
              <h3 className="font-display text-lg font-bold text-[#111111] mb-2">
                No results for &quot;{q}&quot;
              </h3>
              <p className="text-[#6B7280] mb-4">Try a different search term.</p>
              <Link href={pageUrl(1)} className="text-[#16A34A] underline">
                Clear search
              </Link>
              <br />
              <Link
                href={`/dashboard/${orgSlug}/clients/new`}
                className="mt-4 inline-flex items-center gap-2 text-[#16A34A] underline"
              >
                <span>←</span> Create your first client
              </Link>
            </>
          ) : (
            <>
              <h3 className="font-display text-lg font-bold text-[#111111] mb-2">No clients yet</h3>
              <p className="text-[#6B7280] mb-4">
                Start by adding a client to this organization.
              </p>
              <Link href={`/dashboard/${orgSlug}/clients/new`} className="mt-4 inline-block">
                <Button variant="primary">Create your first client</Button>
              </Link>
            </>
          )}
        </div>
      ) : (
        <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] overflow-hidden">
          <table className="w-full text-left text-sm text-[#111111] min-w-full border-collapse">
            <thead>
              <tr className="bg-[#F3F4F6] border-b border-[#F3F4F6]">
                <th scope="col" aria-sort={sort === "name" ? (dir === "asc" ? "ascending" : "descending") : undefined} className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">
                  <Link
                    href={pageUrl(1, "name", toggleDir("name"))}
                    className="flex items-center gap-1 text-[#16A34A] hover:underline"
                  >
                    Name
                    {sort === "name" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                  </Link>
                </th>
                <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Email</th>
                <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Phone</th>
                <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Invoices</th>
                <th scope="col" aria-sort={sort === "created" ? (dir === "asc" ? "ascending" : "descending") : undefined} className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">
                  <Link
                    href={pageUrl(1, "created", toggleDir("created"))}
                    className="flex items-center gap-1 text-[#16A34A] hover:underline"
                  >
                    Created
                    {sort === "created" ? (dir === "asc" ? " ↑" : " ↓") : ""}
                  </Link>
                </th>
                <th scope="col" className="px-4 py-3 text-xs uppercase tracking-wider text-[#6B7280] font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((client) => (
                <tr key={client.id} className="border-b border-[#F3F4F6] hover:bg-[#F9FAFB] transition-colors">
                  <td className="px-4 py-3 font-medium">{client.name}</td>
                  <td className="px-4 py-3">{client.email}</td>
                  <td className="px-4 py-3">{client.phone ?? "—"}</td>
                  <td className="px-4 py-3">{client.invoiceCount}</td>
                  <td className="px-4 py-3 text-[#6B7280]">{new Date(client.createdAt).toLocaleDateString()}</td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/dashboard/${orgSlug}/clients/${client.id}`}
                      className="text-[#16A34A] hover:underline text-sm"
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
        <p className="text-[#6B7280]">
          Showing {from}-{to} of {total}
        </p>
        <div className="flex gap-2">
          {safePage > 1 && (
            <Link
              href={pageUrl(safePage - 1)}
              className="px-3.5 py-2 rounded-xl text-[#111111] border border-[#E5E7EB] bg-white text-sm hover:bg-[#F3F4F6] transition-all"
            >
              Previous
            </Link>
          )}
          {safePage < pageCount && (
            <Link
              href={pageUrl(safePage + 1)}
              className="px-3.5 py-2 rounded-xl text-[#111111] border border-[#E5E7EB] bg-white text-sm hover:bg-[#F3F4F6] transition-all"
            >
              Next
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
