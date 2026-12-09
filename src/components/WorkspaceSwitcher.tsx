"use client";

import { useState, useEffect, useRef } from "react";
import { switchOrgFormAction } from "@/app/dashboard/actions";
import Link from "next/link";

interface Org {
  id: string;
  name: string;
  slug: string;
  role: "OWNER" | "MEMBER";
}

interface WorkspaceSwitcherProps {
  orgs: Org[];
  currentSlug: string;
}

export default function WorkspaceSwitcher({ orgs, currentSlug }: WorkspaceSwitcherProps) {
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node) &&
        menuRef.current &&
        !menuRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const currentOrg = orgs.find((o) => o.slug === currentSlug);

  const chevron = (
    <svg
      className="w-4 h-4 text-[#0F0F0F]/50 transition-transform duration-200"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
      style={{ transform: isOpen ? "rotate(180deg)" : "rotate(0deg)" }}
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
    </svg>
  );

  return (
    <div className="relative inline-block">
      <button
        ref={buttonRef}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className="flex items-center gap-2 px-3.5 py-2.5 bg-white hover:bg-[#F3F4F6] border border-[#E5E7EB] rounded-xl text-[#111111] text-sm font-medium transition-all active:scale-[0.98]"
      >
        <div className="w-6 h-6 rounded-full bg-[#F3F4F6] flex items-center justify-center text-[#166534] font-medium text-[10px]">
          {currentOrg?.name.charAt(0).toUpperCase() || "?"}
        </div>
        <span className="truncate max-w-[120px] text-[#111111]">{currentOrg?.name || "Organization"}</span>
        {chevron}
      </button>

      {isOpen && (
        <div ref={menuRef} className="absolute z-50 mt-2 w-56 bg-white border border-[#E5E7EB] rounded-xl shadow-[0_1px_2px_rgba(0,0,0,0.03)] py-2">
          {orgs.map((org) => (
            <form
              key={org.id}
              action={switchOrgFormAction}
              onSubmit={() => setIsOpen(false)}
              className="border-b border-[#E5E7EB] last:border-0"
            >
              <input type="hidden" name="slug" value={org.slug} />
              <button
                type="submit"
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm transition-all active:scale-[0.98] ${
                  org.slug === currentSlug
                    ? "bg-[#111111] text-white font-medium rounded-xl"
                    : "text-[#6B7280] hover:text-[#111111] hover:bg-[#F3F4F6] rounded-xl"
                }`}
              >
                <div className="w-6 h-6 rounded-full bg-[#F3F4F6] flex items-center justify-center text-[#166534] font-medium text-[10px]">
                  {org.name.charAt(0).toUpperCase()}
                </div>
                <span className="truncate text-[#111111]">{org.name}</span>
                {org.slug === currentSlug && (
                  <svg className="w-4 h-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                )}
              </button>
            </form>
          ))}
          <Link
            href="/dashboard/new"
            className="w-full flex items-center gap-3 px-3.5 py-2.5 text-sm text-[#6B7280] hover:text-[#111111] hover:bg-[#F3F4F6] rounded-xl transition-all"
          >
            <span className="w-6 h-6 rounded-full bg-[#F3F4F6] flex items-center justify-center text-[#166534] font-medium text-[10px]">
              +
            </span>
            <span>Create organization</span>
          </Link>
        </div>
      )}
    </div>
  );
}
