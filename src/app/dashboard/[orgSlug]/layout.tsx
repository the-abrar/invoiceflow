import { auth } from "@/lib/auth";
import { requireOrgPage, getUserOrgs } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import Link from "next/link";
import WorkspaceSwitcher from "@/components/WorkspaceSwitcher";
import { logoutAction } from "@/app/(auth)/actions";

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ orgSlug: string }>;
}

export default async function OrgLayout({ children, params }: LayoutProps) {
  const { orgSlug } = await params;

  // Every page guards itself too (layouts don't re-run on client navigation).
  // The layout still runs the guard to know the role for the shell UI.
  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const { role, org, userId } = guard.ctx;
  const session = await auth();

  const orgs = await getUserOrgs(userId);

  const navLinks = [
    { name: "Overview", href: `/dashboard/${orgSlug}` },
    { name: "Invoices", href: `/dashboard/${orgSlug}/invoices` },
    { name: "Clients", href: `/dashboard/${orgSlug}/clients` },
    { name: "Team", href: `/dashboard/${orgSlug}/team` },
    ...(role === "OWNER"
      ? [
          { name: "Billing", href: `/dashboard/${orgSlug}/billing` },
          { name: "Settings", href: `/dashboard/${orgSlug}/settings` },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-gray-50">
      <nav className="flex flex-col md:flex-row md:justify-between md:items-center bg-white shadow-sm px-4 py-3">
        <div className="flex items-center gap-3 mb-3 md:mb-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 font-medium text-sm">
              {org.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="font-semibold text-gray-800 text-sm">{org.name}</div>
              <div className="text-xs text-gray-500">{org.slug}</div>
            </div>
          </div>
          <WorkspaceSwitcher orgs={orgs} currentSlug={org.slug} />
        </div>

        <div className="hidden md:flex items-center gap-1">
          {navLinks.map((link) => (
            <Link
              key={link.name}
              href={link.href}
              className={`px-3 py-2 text-sm rounded-md transition-colors ${
                link.href === `/dashboard/${orgSlug}`
                  ? "bg-blue-100 text-blue-700 font-medium"
                  : "text-gray-600 hover:bg-gray-100"
              }`}
            >
              {link.name}
            </Link>
          ))}
        </div>

        <div className="hidden md:flex items-center gap-3 ml-auto">
          <span className="text-xs text-gray-500">
            {session?.user.name ?? ""} ({session?.user.email ?? ""})
          </span>
          <form action={logoutAction} className="inline">
            <button
              type="submit"
              className="text-sm text-red-600 hover:bg-red-50 rounded-md px-3 py-2 transition-colors"
            >
              Log out
            </button>
          </form>
        </div>

        <div className="md:hidden flex items-center gap-2 mt-3 md:mt-0">
          <form action={logoutAction} className="inline">
            <button type="submit" className="px-3 py-2 text-sm text-red-600 hover:bg-red-50 rounded-md">
              Logout
            </button>
          </form>
        </div>

        <div className="md:hidden ml-auto mt-3 md:mt-0">
          <span className="text-xs text-gray-500">
            {session?.user.name ?? ""} ({session?.user.email ?? ""})
          </span>
        </div>
      </nav>

      <main className="max-w-4xl mx-auto p-6">
        {children}
      </main>
    </div>
  );
}
