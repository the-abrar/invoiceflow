"use client";

// src/components/PaymentStatusPoller.tsx
// Polls the invoice status API and re-renders when the invoice transitions to
// PAID. Falls back to showing the Pay Now button when not paid.

import { useCallback, useEffect, useState } from "react";
import { PayNowButton } from "./PayNowButton";

export interface PaymentStatusPollerProps {
  publicId: string;
  status: string;
  onPaid?: () => void;
  pollInterval?: number;
}

export function PaymentStatusPoller({
  publicId,
  status,
  onPaid,
  pollInterval = 5000,
}: PaymentStatusPollerProps) {
  const [paid, setPaid] = useState(status === "PAID");

  const handlePaid = useCallback(() => {
    onPaid?.();
  }, [onPaid]);

  useEffect(() => {
    if (paid) return;

    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;

    const poll = async () => {
      try {
        const res = await fetch(`/api/invoice/${publicId}/status`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = await res.json();
          if (data.paid && !cancelled) {
            setPaid(true);
            handlePaid();
            return;
          }
        }
      } catch {
        // Ignore poll failures; retry next interval.
      }
      if (!cancelled) {
        timer = setTimeout(poll, pollInterval);
      }
    };

    poll();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [publicId, paid, pollInterval, handlePaid]);

  if (paid) {
    return (
      <div className="p-4 rounded-xl bg-[#DCFCE7] border border-[#86EFAC] text-[#166534] text-sm">
        Payment confirmed &mdash; thank you!
      </div>
    );
  }

  return <PayNowButton publicId={publicId} />;
}
