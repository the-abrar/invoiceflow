"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

interface MobileMenuProps {
  orgs: { id: string; name: string; slug: string; role: string }[];
  currentSlug: string;
}

export function MobileMenu({ orgs, currentSlug }: MobileMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setIsOpen(false);
  }, [pathname]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, []);

  const currentOrg = orgs.find((o) => o.slug === currentSlug);

  const links = [
    { name: "Overview", href: "/dashboard/[orgSlug]" },
    { name: "Invoices", href: "/dashboard/[orgSlug]/invoices" },
    { name: "Clients", href: "/dashboard/[orgSlug]/clients" },
    { name: "Team", href: "/dashboard/[orgSlug]/team" },
  ];

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen((prev) => !prev)}
        className="text-[#111111]/60 hover:text-[#111111] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]/50"
        aria-label="Open navigation menu"
        aria-expanded={isOpen}
      >
        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      {isOpen && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-[#E5E7EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-4 z-50">
          <div className="px-4 py-2 border-b border-[#E5E7EB] mb-4">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-[#F3F4F6] flex items-center justify-center text-[#166534] font-medium text-sm">
                {currentOrg?.name.charAt(0).toUpperCase() || "?"}
              </div>
              <div className="flex-1">
                <div className="font-display font-semibold text-[#111111] text-sm truncate">{currentOrg?.name || "Organization"}</div>
                <div className="text-xs text-[#6B7280] truncate">{currentOrg?.slug}</div>
              </div>
            </div>
          </div>
          <nav className="space-y-0.5">
            {links.map((link) => {
              const isActive = pathname === link.href.replace("[orgSlug]", currentSlug);
              return (
                <Link
                  key={link.name}
                  href={link.href.replace("[orgSlug]", currentSlug)}
                  onClick={() => setIsOpen(false)}
                  className={`flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]/50 ${
                    isActive
                      ? "bg-[#111111] text-white font-medium"
                      : "text-[#6B7280] hover:text-[#111111] hover:bg-[#F3F4F6]"
                  }`}
                  aria-current={isActive ? "page" : undefined}
                >
                  {link.name}
                </Link>
              );
            })}
          </nav>
          <div className="mt-4 pt-4 border-t border-[#E5E7EB]">
            <div className="text-xs text-[#6B7280] uppercase tracking-wider font-semibold mb-2">Account</div>
            <button
              onClick={() => setIsOpen(false)}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 text-sm text-red-700 rounded-xl border border-red-500/20 bg-red-500/10 hover:bg-red-500/20 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/30"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
              Log out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
