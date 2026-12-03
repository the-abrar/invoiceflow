import Link from "next/link";
import { requireOrgPage, getUserOrgs } from "@/lib/tenant";
import Forbidden from "@/components/Forbidden";
import WorkspaceSwitcher from "@/components/WorkspaceSwitcher";
import { logoutAction } from "@/app/(auth)/actions";
import { MobileMenu } from "@/components/MobileMenu";
import { resetDemoFormAction } from "@/app/demo/actions";
import type { Metadata } from "next";

export async function generateMetadata({ params }: LayoutProps): Promise<Metadata> {
  const { orgSlug } = await params;
  return {
    title: `${orgSlug} - InvoiceFlow`,
    robots: { index: false, follow: false },
  };
}

interface LayoutProps {
  children: React.ReactNode;
  params: Promise<{ orgSlug: string }>;
}

interface NavLink {
  name: string;
  href: string;
  icon: React.ReactNode;
  ownerOnly?: boolean;
}

function makeLinks(orgSlug: string, isOwner: boolean): NavLink[] {
  const base: NavLink[] = [
    { name: "Overview", href: `/dashboard/${orgSlug}`, icon: <OverviewIcon /> },
    { name: "Invoices", href: `/dashboard/${orgSlug}/invoices`, icon: <InvoicesIcon /> },
    { name: "Clients", href: `/dashboard/${orgSlug}/clients`, icon: <ClientsIcon /> },
    { name: "Team", href: `/dashboard/${orgSlug}/team`, icon: <TeamIcon /> },
  ];
  if (isOwner) {
    base.push(
      { name: "Billing", href: `/dashboard/${orgSlug}/billing`, icon: <BillingIcon />, ownerOnly: true },
      { name: "Settings", href: `/dashboard/${orgSlug}/settings`, icon: <SettingsIcon />, ownerOnly: true }
    );
  }
  return base;
}

function OverviewIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 10V3L4 14h7v7l9-11h-7z" />
    </svg>
  );
}

function InvoicesIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
    </svg>
  );
}

function ClientsIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
    </svg>
  );
}

function TeamIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
    </svg>
  );
}

function BillingIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.066 2.573c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.573 1.066c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.066-2.573c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37zm9.75 4.39l-3.33 3.33a1 1 0 01-1.414 0l-3.33-3.33a1 1 0 011.414-1.414l.087.087zm-7.5 0l-.087.087 3.33 3.33a1 1 0 001.414 0l3.33-3.33a1 1 0 00-1.414-1.414l-.087-.087zm-3.33 3.33a1 1 0 01-1.414 0l-3.33 3.33a1 1 0 01-1.414 0l-3.33-3.33a1 1 0 011.414-1.414l3.33 3.33 3.33-3.33a1 1 0 011.414 0z" />
    </svg>
  );
}

function demoHoursRemaining(demoExpiresAt: Date | null): number {
  if (!demoExpiresAt) return 0;
  const ms = demoExpiresAt.getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / (60 * 60 * 1000)));
}

export default async function OrgLayout({ children, params }: LayoutProps) {
  const { orgSlug } = await params;

  const guard = await requireOrgPage(orgSlug);
  if (!guard.ok) {
    return <Forbidden orgSlug={guard.orgSlug} />;
  }

  const { role, org, userId } = guard.ctx;
  const isOwner = role === "OWNER";

  const orgs = await getUserOrgs(userId);
  const links = makeLinks(orgSlug, isOwner);

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Mobile top bar */}
      <div className="md:hidden bg-white border-b border-gray-200 px-4 py-3 z-20">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 font-medium text-sm">
              {org.name.charAt(0).toUpperCase()}
            </div>
            <div>
              <div className="font-semibold text-gray-800 text-sm">{org.name}</div>
              <div className="text-xs text-gray-500">{org.slug}</div>
            </div>
          </div>
          <MobileMenu orgs={orgs} currentSlug={org.slug} />
        </div>
      </div>

      {org.isDemo && (
        <div className="bg-amber-50 border border-amber-200 px-4 py-3">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-3 text-sm">
            <p className="text-amber-800 flex items-center gap-2">
              <span className="font-semibold">Demo workspace with fake data.</span>
              Resets in {demoHoursRemaining(org.demoExpiresAt)} hours.
            </p>
            <div className="flex items-center gap-2">
              {isOwner && (
                <form action={resetDemoFormAction}>
                  <input type="hidden" name="orgSlug" value={org.slug} />
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-amber-700 font-medium bg-amber-100 rounded hover:bg-amber-200 transition-colors"
                  >
                    Reset demo data
                  </button>
                </form>
              )}
              <a
                href="/register"
                className="px-3 py-1.5 text-amber-700 font-medium underline hover:text-amber-900"
              >
                Sign up for real
              </a>
            </div>
          </div>
        </div>
      )}

      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:flex lg:flex-col lg:w-64 lg:bg-white lg:border-r lg:border-gray-200 lg:z-20">
        <div className="p-4 border-b border-gray-200">
          <WorkspaceSwitcher orgs={orgs} currentSlug={org.slug} />
        </div>
        <nav className="flex-1 px-4 space-y-1">
          {links.map((link) => {
            const isActive = link.name === "Overview";
            return (
              <Link
                key={link.name}
                href={link.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  isActive
                    ? "bg-blue-50 text-blue-700"
                    : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                }`}
                aria-current={isActive ? "page" : undefined}
              >
                {link.icon}
                <span>{link.name}</span>
              </Link>
            );
          })}
        </nav>
        <div className="p-4 border-t border-gray-200">
          <div className="space-y-2">
            <div className="text-xs text-gray-500 uppercase tracking-wider font-semibold mb-2">Account</div>
            <button
              formAction={logoutAction}
              className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-red-600 rounded-lg hover:bg-red-50 transition-colors"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              Log out
            </button>
          </div>
        </div>
      </aside>

      <main className="lg:pl-64 min-h-0 min-w-0">
        <div className="w-full min-w-0 max-w-6xl px-4 sm:px-6 lg:px-8 py-8">
          {children}
        </div>
      </main>
    </div>
  );
}
