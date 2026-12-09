"use client";

import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";
import { Button } from "@/components/ui/Button";

interface ForbiddenProps {
  orgSlug: string;
}

export default function Forbidden({ orgSlug }: ForbiddenProps) {
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-8 max-w-md w-full text-center">
        <h2 className="font-display text-lg font-bold text-[#111111] mb-2">
          You don&apos;t have permission to view this page
        </h2>
        <p className="text-[#6B7280] text-sm mb-6">
          Ask an owner of this organization to grant you access.
        </p>
        <div className="space-y-3">
          <Link
            href={`/dashboard/${orgSlug}`}
            className="inline-flex items-center justify-center text-sm text-[#16A34A] hover:text-[#22C55E] font-medium block transition-transform duration-100 active:scale-[0.98]"
          >
            <span className="mr-2">←</span> Back to overview
          </Link>
          <form action={logoutAction} className="inline-block">
            <Button variant="glass" type="submit" className="text-xs px-3.5 py-2">
              <span className="mr-2">→</span> Log out
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
