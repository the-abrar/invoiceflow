// src/app/invoice/[publicId]/error.tsx
"use client";

import Link from "next/link";

interface ErrorProps {
  reset: () => void;
}

export default function PublicInvoiceError({ reset }: ErrorProps) {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="bg-card p-8 rounded-2xl shadow-sm border border-border max-w-md w-full text-center">
        <h2 className="font-display text-lg font-bold tracking-tight text-charcoal mb-2">Invoice not available</h2>
        <p className="text-foreground/50 text-sm mb-6">
          We couldn&rsquo;t load this invoice. It may have been removed or the link may be invalid.
        </p>
        <div className="space-y-3">
          <button
            onClick={() => reset()}
            className="w-full px-4 py-2 bg-charcoal text-white rounded-xl font-medium hover:bg-gray-800 transition-transform duration-100 active:scale-[0.98]"
          >
            Try again
          </button>
          <Link
            href="/"
            className="inline-flex items-center text-sm text-sage hover:underline transition-transform duration-100 active:scale-[0.98]"
          >
            <span className="mr-2">←</span> Back to home
          </Link>
        </div>
      </div>
    </div>
  );
}
