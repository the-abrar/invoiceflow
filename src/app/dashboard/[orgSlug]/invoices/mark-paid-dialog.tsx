"use client";

// src/app/dashboard/[orgSlug]/invoices/mark-paid-dialog.tsx
// Accessible "Mark as paid" dialog. Payment date defaults to today, optional
// note (max 300), pending state, no double submit.

import { useActionState, useCallback, useRef, useEffect } from "react";
import { SubmitButton } from "@/components/FormField";
import { markPaidAction } from "./status-actions";

interface MarkPaidDialogProps {
  orgSlug: string;
  invoiceId: string;
  issueDate: string; // YYYY-MM-DD
  todayInputValue: string; // YYYY-MM-DD
  open: boolean;
  onClose: () => void;
  onPaid: () => void;
}

export function MarkPaidDialog({
  orgSlug,
  invoiceId,
  issueDate,
  todayInputValue,
  open,
  onClose,
  onPaid,
}: MarkPaidDialogProps) {
  const [state, markPaid, isPending] = useActionState(
    markPaidAction.bind(null, orgSlug, invoiceId),
    null
  );
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state?.ok) {
      onPaid();
      onClose();
    }
  }, [state?.ok, onPaid, onClose]);

  const setToday = useCallback(() => {
    const input = formRef.current?.elements.namedItem("paidDate") as HTMLInputElement | null;
    if (input) input.value = todayInputValue;
  }, [todayInputValue]);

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
          <h3 className="text-lg font-bold text-gray-800" id="mark-paid-dialog-title">
            Mark as paid
          </h3>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <span aria-hidden="true">×</span>
            <span className="sr-only">Close</span>
          </button>
        </div>

        <p className="text-sm text-gray-500 mb-4">Record a payment for this invoice.</p>

        <form ref={formRef} action={markPaid} className="space-y-3" onSubmit={(e) => e.preventDefault()}>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Payment date</label>
            <input
              name="paidDate"
              type="date"
              defaultValue={todayInputValue}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:outline-none"
            />
            <p className="text-xs text-gray-500 mt-1">
              Cannot be in the future or before the issue date ({issueDate}).
            </p>
            {state?.fieldErrors?.paidDate && (
              <p className="text-sm text-red-600">{state.fieldErrors.paidDate.join(" ")}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Payment note (optional)
            </label>
            <textarea
              name="paymentNote"
              rows={3}
              maxLength={300}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:outline-none"
              placeholder="e.g. Bank transfer ref 123"
            />
            <p className="text-xs text-gray-500 mt-1">Up to 300 characters</p>
            {state?.fieldErrors?.paymentNote && (
              <p className="text-sm text-red-600">{state.fieldErrors.paymentNote.join(" ")}</p>
            )}
          </div>

          <button
            type="button"
            onClick={setToday}
            className="text-xs text-blue-600 hover:underline mb-2"
          >
            Set to today ({todayInputValue})
          </button>

          <div className="flex justify-end gap-3 mt-4">
            <button type="button" onClick={onClose} disabled={isPending} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors">
              Cancel
            </button>
            <SubmitButton loading={isPending}>{isPending ? "Marking paid..." : "Mark as paid"}</SubmitButton>
          </div>
        </form>
      </div>
    </dialog>
  );
}
