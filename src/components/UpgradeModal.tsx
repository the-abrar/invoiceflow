"use client";

// src/components/UpgradeModal.tsx
// Accessible upgrade modal shown when a Free org hits the invoice limit.
// Escape closes; buttons are labelled; focus is managed on open/close.

import { useCallback, useEffect, useRef } from "react";
import { PRO_PRICE_LABEL } from "@/lib/plan-constants";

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
      <div className="bg-white p-6 rounded-lg shadow-xl border border-gray-200 w-full max-w-md mx-4">
        <h3 className="text-lg font-bold text-gray-800 mb-2">Free monthly limit reached</h3>
        <p className="text-gray-600 mb-4">
          You&apos;ve used {used} of {limit} invoices this month. The limit resets on the first day of the next month.
        </p>

        {isOwner ? (
          <>
            <p className="text-sm text-gray-500 mb-4">
              Upgrade to Pro for unlimited invoices per month ({PRO_PRICE_LABEL}).
            </p>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors"
              >
                Maybe later
              </button>
              <a
                href={`/dashboard/${orgSlug}/billing`}
                className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
              >
                Upgrade to Pro
              </a>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-gray-600 mb-4">
              Your organization reached the Free limit. Ask an owner to upgrade.
            </p>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors"
              >
                OK
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
