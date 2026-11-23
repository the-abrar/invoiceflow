import { getSessionUser } from "@/lib/session";
import { getUserOrgs } from "@/lib/tenant";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export default async function DashboardPage() {
  const sessionState = await getSessionUser();
  if (sessionState.kind === "stale") {
    redirect("/api/auth/clear-session");
  }
  if (sessionState.kind === "unauthenticated") {
    redirect("/login");
  }

  const orgs = await getUserOrgs(sessionState.user.id);

  if (orgs.length === 0) {
    redirect("/dashboard/new");
  }

  const cookieStore = await cookies();
  const lastOrg = cookieStore.get("last_org")?.value;

  const lastOrgMembership = orgs.find((o) => o.slug === lastOrg);
  const targetSlug = lastOrgMembership ? lastOrg : orgs[0].slug;

  redirect(`/dashboard/${targetSlug}`);
}
