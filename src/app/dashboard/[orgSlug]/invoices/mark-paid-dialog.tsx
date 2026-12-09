"use client";

// src/app/dashboard/[orgSlug]/invoices/mark-paid-dialog.tsx
// Accessible "Mark as paid" dialog. Payment date defaults to today, optional
// note (max 300), pending state, no double submit.

import { useActionState, useCallback, useRef, useEffect } from "react";
import { Button } from "@/components/ui/Button";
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
      <div className="bg-white border border-[#E5E7EB] shadow-[0_1px_2px_rgba(0,0,0,0.03)] rounded-3xl p-6 w-full max-w-md mx-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-display text-lg font-bold text-[#111111]" id="mark-paid-dialog-title">
            Mark as paid
          </h3>
          <button type="button" onClick={onClose} className="text-[#111111]/40 hover:text-[#111111]/60">
            <span aria-hidden="true">×</span>
            <span className="sr-only">Close</span>
          </button>
        </div>

        <p className="text-sm text-[#6B7280] mb-4">Record a payment for this invoice.</p>

        <form ref={formRef} action={markPaid} className="space-y-3" onSubmit={(e) => e.preventDefault()}>
          <div>
            <label className="block text-sm font-medium text-[#111111] mb-1">Payment date</label>
            <input
              name="paidDate"
              type="date"
              defaultValue={todayInputValue}
              className="w-full min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all"
            />
            <p className="text-xs text-[#6B7280] mt-1">
              Cannot be in the future or before the issue date ({issueDate}).
            </p>
            {state?.fieldErrors?.paidDate && (
              <p className="text-sm text-[#D97706]">{state.fieldErrors.paidDate.join(" ")}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-[#111111] mb-1">
              Payment note (optional)
            </label>
            <textarea
              name="paymentNote"
              rows={3}
              maxLength={300}
              className="w-full min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all"
              placeholder="e.g. Bank transfer ref 123"
            />
            <p className="text-xs text-[#6B7280] mt-1">Up to 300 characters</p>
            {state?.fieldErrors?.paymentNote && (
              <p className="text-sm text-[#D97706]">{state.fieldErrors.paymentNote.join(" ")}</p>
            )}
          </div>

          <button
            type="button"
            onClick={setToday}
            className="text-xs text-[#16A34A] hover:underline mb-2 font-medium"
          >
            Set to today ({todayInputValue})
          </button>

          <div className="flex justify-end gap-3 mt-4">
            <Button variant="glass" onClick={onClose} disabled={isPending}>
              Cancel
            </Button>
            <Button variant="accent" loading={isPending} type="submit">
              {isPending ? "Marking paid…" : "Mark as paid"}
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
