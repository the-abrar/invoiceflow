"use client";

// src/app/dashboard/[orgSlug]/invoices/revert-paid-dialog.tsx
// Accessible "Mark as unpaid" confirmation dialog. OWNER only.

import { useActionState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { revertPaidAction } from "./status-actions";

interface RevertPaidDialogProps {
  orgSlug: string;
  invoiceId: string;
  invoiceNumber: string;
  open: boolean;
  onClose: () => void;
  onReverted: () => void;
}

export function RevertPaidDialog({
  orgSlug,
  invoiceId,
  invoiceNumber,
  open,
  onClose,
  onReverted,
}: RevertPaidDialogProps) {
  const [state, revert, isPending] = useActionState(
    revertPaidAction.bind(null, orgSlug, invoiceId),
    null
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok) {
      onReverted();
      onClose();
    }
  }, [state?.ok, onReverted, onClose]);

  if (!open) return null;

  return (
    <dialog
      className="fixed inset-0 z-50 flex items-center justify-center"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="bg-white border border-[#E5E7EB] shadow-[0_1px_2px_rgba(0,0,0,0.03)] rounded-3xl p-6 w-full max-w-md mx-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display text-lg font-bold text-[#111111]" id="revert-paid-dialog-title">
            Mark as unpaid
          </h3>
          <button type="button" onClick={onClose} className="text-[#111111]/40 hover:text-[#111111]/60">
            <span aria-hidden="true">×</span>
            <span className="sr-only">Close</span>
          </button>
        </div>

        <p className="text-sm text-[#6B7280] mb-4">
          Are you sure you want to mark <span className="font-medium text-[#111111]">&quot;{invoiceNumber}&quot;</span> as unpaid? This moves it back to Sent and clears the payment date.
        </p>

        {state?.error && (
          <p className="text-sm text-[#D97706] mb-4">{state.message ?? "Failed to revert the invoice."}</p>
        )}

        <form ref={formRef} action={revert} className="mt-4" onSubmit={(e) => e.preventDefault()}>
          <div className="flex justify-end gap-3">
            <Button variant="glass" onClick={onClose} disabled={isPending}>
              Cancel
            </Button>
            <Button variant="danger" loading={isPending} type="submit">
              {isPending ? "Reverting…" : "Mark as unpaid"}
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
