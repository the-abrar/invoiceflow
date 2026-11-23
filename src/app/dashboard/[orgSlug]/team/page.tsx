import { requireOrgPage } from "@/lib/tenant";
import { getSessionUser } from "@/lib/session";
import { tenantDb } from "@/lib/tenant-db";
import Forbidden from "@/components/Forbidden";
import { InviteForm } from "./invite-form";
import { PendingRow } from "./pending-row";

interface PageProps {
  params: Promise<{ orgSlug: string }>;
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

  // Fetch members through tenantDb (Membership is org-scoped).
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

  // Fetch pending invitations through tenantDb (Invitation is org-scoped).
  const pendingInvites = (await tenantDb(guard.ctx.org.id).invitation.findMany({
    where: { acceptedAt: null },
    select: { id: true, email: true, role: true, expiresAt: true },
    orderBy: [{ createdAt: "asc" }],
  })) as PendingInvite[];

  return (
    <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-100">
      <h2 className="text-lg font-bold text-gray-800 mb-4">Team</h2>

      {/* Members list */}
      <div className="mb-6">
        <h3 className="text-sm font-semibold text-gray-700 mb-2">Members</h3>
        {members.length === 0 ? (
          <p className="text-gray-500 text-sm">No members yet.</p>
        ) : (
          <ul className="space-y-2">
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between px-4 py-2 bg-gray-50 rounded">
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
        <>
          {/* Invite form */}
          <div className="mb-6">
            <h3 className="text-sm font-semibold text-gray-700 mb-2">Invite teammate</h3>
            <InviteForm orgSlug={orgSlug} />
          </div>

          {/* Pending invitations */}
          <div>
            <h3 className="text-sm font-semibold text-gray-700 mb-2">Pending invitations</h3>
            {pendingInvites.length === 0 ? (
              <p className="text-gray-500 text-sm">No pending invitations.</p>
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
        </>
      ) : (
        <p className="text-sm text-gray-500">Only owners can invite teammates.</p>
      )}
    </div>
  );
}
