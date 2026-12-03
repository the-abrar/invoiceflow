// src/app/invoice/[publicId]/error.tsx
"use client";

import Link from "next/link";

interface ErrorProps {
  reset: () => void;
}

export default function PublicInvoiceError({ reset }: ErrorProps) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="bg-white p-8 rounded-lg shadow-sm border border-gray-100 max-w-md w-full text-center">
        <h2 className="text-lg font-bold text-gray-800 mb-2">Invoice not available</h2>
        <p className="text-gray-500 text-sm mb-6">
          We couldn&rsquo;t load this invoice. It may have been removed or the link may be invalid.
        </p>
        <div className="space-y-3">
          <button
            onClick={() => reset()}
            className="w-full px-4 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 transition-colors"
          >
            Try again
          </button>
          <Link
            href="/"
            className="inline-flex items-center text-sm text-blue-600 hover:underline"
          >
            <span className="mr-2">←</span> Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
