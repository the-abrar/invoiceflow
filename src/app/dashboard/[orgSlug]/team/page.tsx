import { requireOrgPage } from "@/lib/tenant";
import { getSessionUser } from "@/lib/session";
import { tenantDb } from "@/lib/tenant-db";
import Forbidden from "@/components/Forbidden";
import { PageHeader } from "@/components/PageHeader";
import { EmptyState } from "@/components/EmptyState";
import { InviteForm } from "./invite-form";
import { PendingRow } from "./pending-row";
import Link from "next/link";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<import("next").Metadata> {
  const { orgSlug } = await params;
  return { title: `Team - ${orgSlug} - InvoiceFlow` };
}

interface Member {
  id: string;
  name: string;
  email: string;
  role: "OWNER" | "MEMBER";
  isYou: boolean;
}

interface PendingInvite {
  id: string;
  email: string;
  role: "OWNER" | "MEMBER";
  expiresAt: Date;
}

export default async function TeamPage({ params }: PageProps) {
  const { orgSlug } = await params;
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const { role } = guard.ctx;
  const isOwner = role === "OWNER";

  const sessionState = await getSessionUser();
  const currentUserEmail =
    sessionState.kind === "authenticated" ? sessionState.user.email.toLowerCase() : "";

  const memberships = (await tenantDb(guard.ctx.org.id).membership.findMany({
    select: {
      id: true,
      role: true,
      user: { select: { name: true, email: true } },
    },
    orderBy: [{ user: { name: "asc" } }],
  })) as Array<{ id: string; role: string; user: { name: string | null; email: string } | null }>;

  const members: Member[] = memberships.map((m) => ({
    id: m.id,
    name: m.user?.name ?? "",
    email: m.user?.email ?? "",
    role: m.role as "OWNER" | "MEMBER",
    isYou: m.user?.email?.toLowerCase() === currentUserEmail,
  }));

  const pendingInvites = (await tenantDb(guard.ctx.org.id).invitation.findMany({
    where: { acceptedAt: null },
    select: { id: true, email: true, role: true, expiresAt: true },
    orderBy: [{ createdAt: "asc" }],
  })) as PendingInvite[];

  return (
    <div className="bg-slate-50 min-h-screen">
      <PageHeader
        title="Team"
        subtitle="Manage organization members and invitations"
        right={
          <span
            className={`px-3 py-1.5 rounded-md text-xs font-medium uppercase tracking-wider ${
              isOwner ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-700"
            }`}
          >
            {role}
          </span>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Members list */}
        <div className="lg:col-span-2 bg-white rounded-lg border border-gray-100 shadow-sm p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-gray-700">Members</h3>
            <span className="text-xs text-gray-500">{members.length} member{members.length !== 1 ? "s" : ""}</span>
          </div>
          {members.length === 0 ? (
            <EmptyState title="No members yet" description="You are the only member of this organization." />
          ) : (
            <ul className="space-y-2">
              {members.map((m) => (
                <li key={m.id} className="flex items-center justify-between px-4 py-2.5 bg-gray-50 rounded-lg">
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-gray-800">{m.name}</span>
                    <span className="text-xs text-gray-500 truncate max-w-xs">{m.email}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-xs font-medium px-2 py-1 rounded ${
                        m.role === "OWNER" ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-700"
                      }`}
                    >
                      {m.role}
                    </span>
                    {m.isYou && <span className="text-xs text-blue-600 font-medium">You</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {isOwner ? (
          <div className="lg:col-span-1 space-y-6">
            {/* Invite form */}
            <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6">
              <h3 className="text-sm font-semibold text-gray-700 mb-4">Invite teammate</h3>
              <InviteForm orgSlug={orgSlug} />
            </div>

            {/* Pending invitations */}
            <div className="bg-white rounded-lg border border-gray-100 shadow-sm p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-sm font-semibold text-gray-700">Pending invitations</h3>
                <span className="text-xs text-gray-500">{pendingInvites.length}</span>
              </div>
              {pendingInvites.length === 0 ? (
                <EmptyState title="No pending invitations" description="Invite a teammate to get started." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-gray-200 text-left">
                        <th className="px-4 py-2 text-gray-500 font-medium">Email</th>
                        <th className="px-4 py-2 text-gray-500 font-medium">Role</th>
                        <th className="px-4 py-2 text-gray-500 font-medium">Expires</th>
                        <th className="px-4 py-2 text-gray-500 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {pendingInvites.map((inv) => {
                        const daysLeft = Math.ceil(
                          (inv.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24)
                        );
                        return (
                          <tr key={inv.id} className="hover:bg-gray-50">
                            <td className="px-4 py-3 text-gray-800">{inv.email}</td>
                            <td className="px-4 py-3">
                              <span
                                className={`text-xs font-medium px-2 py-1 rounded ${
                                  inv.role === "OWNER" ? "bg-blue-100 text-blue-700" : "bg-gray-100 text-gray-700"
                                }`}
                              >
                                {inv.role}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-gray-500">
                              {daysLeft > 0 ? `${daysLeft} day${daysLeft !== 1 ? "s" : ""} left` : "Expired"}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <PendingRow orgSlug={orgSlug} invitation={inv} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="lg:col-span-1 bg-white rounded-lg border border-gray-100 shadow-sm p-6">
            <h3 className="text-sm font-semibold text-gray-700 mb-3">Invite teammate</h3>
            <p className="text-sm text-gray-500 mb-3">Only owners can invite teammates.</p>
            <Link href={`/dashboard/${orgSlug}`} className="text-sm text-blue-600 hover:underline">
              ← Back to overview
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
