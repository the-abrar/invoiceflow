"use client";

// src/app/dashboard/[orgSlug]/billing/checkout-status-poller.tsx
// Client component that polls the billing page after a successful checkout
// redirect until Stripe's webhook flips the org to Pro, then shows a green
// banner. It NEVER changes the plan itself; it only triggers router.refresh()
// so the server re-renders the page with the webhook-updated plan.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 20000;

interface CheckoutStatusPollerProps {
  // Serializable prop only: the current plan string read from the server.
  plan: string;
}

export function CheckoutStatusPoller({ plan }: CheckoutStatusPollerProps) {
  const router = useRouter();
  const [flipped, setFlipped] = useState(false);
  const [polling, setPolling] = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const deadlineRef = useRef<number>(0);

  useEffect(() => {
    if (plan === "PRO") {
      setFlipped(true);
      setPolling(false);
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }

    const start = Date.now();
    deadlineRef.current = start + POLL_TIMEOUT_MS;
    setPolling(true);

    intervalRef.current = setInterval(() => {
      const now = Date.now();
      if (now >= deadlineRef.current) {
        clearInterval(intervalRef.current!);
        intervalRef.current = null;
        setPolling(false);
        return;
      }
      router.refresh();
    }, POLL_INTERVAL_MS);

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      setPolling(false);
    };
  }, [plan, router]);

  if (flipped) {
    return (
      <div className="max-w-2xl mb-6 bg-green-50 border border-green-200 text-green-800 rounded-xl p-3 text-sm">
        You&apos;re on Pro
      </div>
    );
  }

  if (polling) {
    return (
      <div className="max-w-2xl mb-6 bg-blue-50 border border-blue-200 text-blue-800 rounded-xl p-3 text-sm">
        Still waiting for Stripe. In development make sure `stripe listen` is
        running; otherwise refresh in a moment.
      </div>
    );
  }

  return null;
}
