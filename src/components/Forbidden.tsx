"use client";

import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";

interface ForbiddenProps {
  orgSlug: string;
}

export default function Forbidden({ orgSlug }: ForbiddenProps) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full">
        <h2 className="text-lg font-bold text-gray-800 mb-2">
          You don&apos;t have permission to view this page
        </h2>
        <p className="text-gray-500 text-sm mb-6">
          Ask an owner of this organization to grant you access.
        </p>
        <div className="space-y-3">
          <Link
            href={`/dashboard/${orgSlug}`}
            className="inline-flex items-center text-sm text-blue-600 hover:underline block text-center"
          >
            <span className="mr-2">←</span> Back to overview
          </Link>
          <form action={logoutAction} className="inline-block">
            <button
              type="submit"
              className="text-sm text-red-600 hover:bg-red-50 rounded-md px-3 py-2 inline-flex items-center justify-center"
            >
              <span className="mr-2">→</span> Log out
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
