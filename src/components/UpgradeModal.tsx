"use client";

// src/components/UpgradeModal.tsx
// Accessible upgrade modal shown when a Free org hits the invoice limit.
// Escape closes; buttons are labelled; focus is managed on open/close.

import { useCallback, useEffect, useRef } from "react";
import { PRO_PRICE_LABEL } from "@/lib/plan-constants";
import { Button } from "@/components/ui/Button";

interface UpgradeModalProps {
  open: boolean;
  onClose: () => void;
  orgSlug: string;
  used: number;
  limit: number;
  role: "OWNER" | "MEMBER";
}

export function UpgradeModal({ open, onClose, orgSlug, used, limit, role }: UpgradeModalProps) {
  const previousFocus = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const handleClose = useCallback(() => {
    onClose();
    previousFocus.current?.focus();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    previousFocus.current = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const firstButton = dialog.querySelector("button");
    if (firstButton) {
      (firstButton as HTMLElement).focus();
    }
    return () => {
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [open]);

  if (!open) return null;

  const isOwner = role === "OWNER";

  return (
    <dialog
      ref={dialogRef}
      className="fixed inset-0 z-50 flex items-center justify-center"
      onCancel={handleClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) handleClose();
      }}
    >
    <div className="bg-white border border-[#E5E7EB] shadow-[0_1px_2px_rgba(0,0,0,0.03)] rounded-3xl p-6 w-full max-w-md mx-4">
      <h3 className="font-display text-lg font-bold text-[#111111] mb-2">Free monthly limit reached</h3>
      <p className="text-[#6B7280] mb-4">
        You&apos;ve used {used} of {limit} invoices this month. The limit resets on the first day of the next month.
      </p>

      {isOwner ? (
        <>
          <p className="text-sm text-[#6B7280] mb-4">
            Upgrade to Pro for unlimited invoices per month ({PRO_PRICE_LABEL}).
          </p>
          <div className="flex justify-end gap-3">
            <Button variant="glass" onClick={handleClose}>
              Maybe later
            </Button>
            <a
              href={`/dashboard/${orgSlug}/billing`}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap bg-[#111111] text-white hover:bg-[#262626] active:scale-[0.99] shadow-sm transition-all cursor-pointer"
            >
              Upgrade to Pro
            </a>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-[#6B7280] mb-4">
            Your organization reached the Free limit. Ask an owner to upgrade.
          </p>
          <div className="flex justify-end">
            <Button variant="glass" onClick={handleClose}>
              OK
            </Button>
          </div>
        </>
      )}
    </div>
    </dialog>
  );
}
