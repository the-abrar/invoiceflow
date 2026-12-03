"use client";

// src/components/PayNowButton.tsx
// Client button that starts Stripe Checkout (mode: payment) via a server
// action, then redirects to Stripe. Shows a success state when the return URL
// carries ?payment=success.

import { payInvoiceAction } from "@/app/invoice/[publicId]/actions";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

export function PayNowButton({ publicId }: { publicId: string }) {
  const searchParams = useSearchParams();
  const payment = searchParams.get("payment");
  const [loading, setLoading] = useState(false);

  if (payment === "success") {
    return (
      <div className="p-4 bg-green-50 border border-green-200 rounded-md text-green-800 text-sm">
        Payment confirmed &mdash; thank you!
      </div>
    );
  }

  if (payment === "canceled") {
    return (
      <div className="p-4 bg-amber-50 border border-amber-200 rounded-md text-amber-800 text-sm">
        Payment was canceled. You can try again below.
      </div>
    );
  }

  const handlePay = async () => {
    setLoading(true);
    try {
      const result = await payInvoiceAction(publicId);
      if (result.ok && result.checkoutUrl) {
        window.location.href = result.checkoutUrl;
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      onClick={handlePay}
      disabled={loading}
      className="w-full px-4 py-2 bg-blue-600 text-white rounded-md font-medium hover:bg-blue-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
    >
      {loading ? "Starting payment&hellip;" : "Pay now"}
    </button>
  );
}
