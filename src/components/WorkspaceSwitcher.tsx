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

  return (
    <div className="relative inline-block">
      <button
        ref={buttonRef}
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className="flex items-center gap-2 px-3 py-2 bg-gray-100 hover:bg-gray-200 rounded-md text-gray-700 text-sm font-medium transition-colors"
      >
        <div className="w-6 h-6 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 font-medium text-[10px]">
          {currentOrg?.name.charAt(0).toUpperCase() || "?"}
        </div>
        <span className="truncate max-w-[120px]">{currentOrg?.name || "Organization"}</span>
        <span className="w-4 h-4 border-t border-b border-gray-500 transition-transform duration-200" style={{ transform: isOpen ? "rotate(180deg)" : "rotate(0deg)" }} />
      </button>

      {isOpen && (
        <div ref={menuRef} className="absolute z-50 mt-2 w-56 bg-white border border-gray-200 rounded-lg shadow-lg py-2">
          {orgs.map((org) => (
            <form
              key={org.id}
              action={switchOrgFormAction}
              onSubmit={() => setIsOpen(false)}
              className="border-b border-gray-50 last:border-0"
            >
              <input type="hidden" name="slug" value={org.slug} />
              <button
                type="submit"
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm transition-colors ${
                  org.slug === currentSlug
                    ? "bg-blue-50 text-blue-700 font-medium"
                    : "text-gray-700 hover:bg-gray-100"
                }`}
              >
                <div className="w-6 h-6 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 font-medium text-[10px]">
                  {org.name.charAt(0).toUpperCase()}
                </div>
                <span className="truncate">{org.name}</span>
                {org.slug === currentSlug && (
                  <span className="ml-auto w-4 h-4 text-blue-600">✓</span>
                )}
              </button>
            </form>
          ))}
          <Link
            href="/dashboard/new"
            className="w-full flex items-center gap-3 px-3 py-2 text-sm text-gray-600 hover:bg-gray-100 transition-colors"
          >
            <span className="w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center text-gray-500 font-medium text-[10px]">
              +
            </span>
            <span>Create organization</span>
          </Link>
        </div>
      )}
    </div>
  );
}
