"use client";

// src/app/global-error.tsx
// Global error boundary for errors in the root layout (outside any route
// segment). Shows a friendly message and never leaks stack traces.
import Link from "next/link";

interface GlobalErrorProps {
  error: Error;
  reset: () => void;
}

export default function GlobalError({ error, reset }: GlobalErrorProps) {
  console.error(error);
  return (
    <html>
      <body className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="bg-card p-8 rounded-2xl shadow-sm border border-border max-w-md w-full text-center">
          <h2 className="font-display text-lg font-bold tracking-tight text-charcoal mb-2">Something went wrong</h2>
          <p className="text-foreground/50 text-sm mb-6">
            An unexpected error occurred.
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
      </body>
    </html>
  );
}
