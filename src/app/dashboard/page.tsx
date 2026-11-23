import { auth } from "@/lib/auth";
import { getUserOrgs } from "@/lib/tenant";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export default async function DashboardPage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  const orgs = await getUserOrgs(session.user.id);

  if (orgs.length === 0) {
    redirect("/dashboard/new");
  }

  const cookieStore = await cookies();
  const lastOrg = cookieStore.get("last_org")?.value;

  const lastOrgMembership = orgs.find((o) => o.slug === lastOrg);
  const targetSlug = lastOrgMembership ? lastOrg : orgs[0].slug;

  redirect(`/dashboard/${targetSlug}`);
}
