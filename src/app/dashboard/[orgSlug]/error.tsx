"use client";

import Link from "next/link";
import { logoutAction } from "@/app/(auth)/actions";

interface ErrorProps {
  reset: () => void;
}

export default function OrgError({ reset }: ErrorProps) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full text-center">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Something went wrong</h2>
        <p className="text-gray-500 text-sm mb-6">
          An unexpected error occurred while loading this organization.
        </p>
        <div className="space-y-3">
          <button
            onClick={() => reset()}
            className="w-full px-4 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 transition-colors"
          >
            Try again
          </button>
          <Link
            href="/dashboard"
            className="inline-flex items-center text-sm text-blue-600 hover:underline"
          >
            <span className="mr-2">←</span> Back to dashboard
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
