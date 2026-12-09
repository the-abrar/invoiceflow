"use client";

// src/components/PayNowButton.tsx
// Client button that starts Stripe Checkout (mode: payment) via a server
// action, then redirects to Stripe. Shows a success state when the return URL
// carries ?payment=success.

import { payInvoiceAction } from "@/app/invoice/[publicId]/actions";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { useState } from "react";

export function PayNowButton({ publicId }: { publicId: string }) {
  const searchParams = useSearchParams();
  const payment = searchParams.get("payment");
  const [loading, setLoading] = useState(false);

  if (payment === "success") {
    return (
      <div className="p-4 rounded-xl bg-[#DCFCE7] border border-[#86EFAC] text-[#166534] text-sm">
        Payment confirmed &mdash; thank you!
      </div>
    );
  }

  if (payment === "canceled") {
    return (
      <div className="p-4 rounded-xl bg-[#D97706]/10 border border-[#D97706]/30 text-[#9A3412] text-sm">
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
    <Button variant="primary" onClick={handlePay} disabled={loading} className="w-full">
      {loading ? "Starting payment…" : "Pay now"}
    </Button>
  );
}
