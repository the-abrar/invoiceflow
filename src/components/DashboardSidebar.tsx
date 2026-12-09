"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

interface NavLink {
  name: string;
  href: string;
  icon: React.ReactNode;
}

interface DashboardSidebarProps {
  links: NavLink[];
}

function normalizePath(p: string): string {
  return p.replace(/\/+$/, "") || "/";
}

export function DashboardSidebar({ links }: DashboardSidebarProps) {
  const pathname = usePathname();
  const current = normalizePath(pathname);

  return (
    <nav className="flex-1 px-4 space-y-0.5">
      {links.map((link) => {
        const itemHref = normalizePath(link.href);
        const isOverview = link.name === "Overview";
        // Overview matches EXACTLY only; sub-routes match exact or prefix.
        const isActive = isOverview ? current === itemHref : current === itemHref || current.startsWith(`${itemHref}/`);

        return (
          <Link
            key={link.name}
            href={link.href}
            className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22C55E]/30 ${
              isActive
                ? "bg-[#111111] text-white font-medium shadow-xs"
                : "text-[#6B7280] hover:text-[#111111] hover:bg-[#F3F4F6]"
            }`}
            aria-current={isActive ? "page" : undefined}
          >
            {link.icon}
            <span className={isActive ? "font-medium" : "font-normal"}>{link.name}</span>
          </Link>
        );
      })}
    </nav>
  );
}
