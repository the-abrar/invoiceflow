"use client";

// src/app/dashboard/[orgSlug]/invoices/revert-paid-dialog.tsx
// Accessible "Mark as unpaid" confirmation dialog. OWNER only.

import { useActionState, useRef, useEffect } from "react";
import { SubmitButton } from "@/components/FormField";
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
      <div className="bg-white p-6 rounded-xl shadow-xl border border-gray-200 w-full max-w-md mx-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-gray-800" id="revert-paid-dialog-title">
            Mark as unpaid
          </h3>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <span aria-hidden="true">×</span>
            <span className="sr-only">Close</span>
          </button>
        </div>

        <p className="text-sm text-gray-500 mb-4">
          Are you sure you want to mark <span className="font-medium">&quot;{invoiceNumber}&quot;</span> as unpaid? This moves it back to Sent and clears the payment date.
        </p>

        {state?.error && (
          <p className="text-sm text-red-600 mb-4">{state.message ?? "Failed to revert the invoice."}</p>
        )}

        <form ref={formRef} action={revert} className="mt-4" onSubmit={(e) => e.preventDefault()}>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} disabled={isPending} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors">
              Cancel
            </button>
            <SubmitButton loading={isPending}>
              {isPending ? "Reverting..." : "Mark as unpaid"}
            </SubmitButton>
          </div>
        </form>
      </div>
    </dialog>
  );
}
