"use client";

import Link from "next/link";

interface ForbiddenProps {
  orgSlug: string;
}

/**
 * 403 UI. Rendered by a page/layout when requireOrgPage reports a forbidden
 * result (member, but role too low). Never reveals org data beyond the slug,
 * which the caller already knows from the URL.
 */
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
        <Link
          href={`/dashboard/${orgSlug}`}
          className="inline-flex items-center text-sm text-blue-600 hover:underline"
        >
          <span className="mr-2">←</span> Back to overview
        </Link>
      </div>
    </div>
  );
}
