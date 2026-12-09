"use client";

// src/app/dashboard/[orgSlug]/invoices/send-invoice-dialog.tsx
// Accessible "Send invoice" dialog. Escape closes, labelled controls, pending
// state, no double submit. On EMAIL_FAILED shows an amber notice with a
// "Mark as sent anyway" fallback.

import { useActionState, useCallback, useEffect, useRef } from "react";
import { Button } from "@/components/ui/Button";
import { sendInvoiceAction } from "./status-actions";

interface SendInvoiceDialogProps {
  orgSlug: string;
  invoiceId: string;
  clientName: string;
  clientEmail: string;
  invoiceNumber: string;
  total: string;
  dueDate: string;
  open: boolean;
  onClose: () => void;
  onSent: () => void;
}

export function SendInvoiceDialog({
  orgSlug,
  invoiceId,
  clientName,
  clientEmail,
  invoiceNumber,
  total,
  dueDate,
  open,
  onClose,
  onSent,
}: SendInvoiceDialogProps) {
  const [state, sendAction, isPending] = useActionState(
    sendInvoiceAction.bind(null, orgSlug, invoiceId),
    null
  );
  const formRef = useRef<HTMLFormElement>(null);

  const handleMarkSentAnyway = useCallback(() => {
    const form = formRef.current;
    if (!form) return;
    const hidden = form.elements.namedItem("markSentAnyway") as HTMLInputElement | null;
    const sendEmail = form.elements.namedItem("sendEmail") as HTMLInputElement | null;
    if (hidden) hidden.value = "true";
    if (sendEmail) sendEmail.checked = false;
    form.requestSubmit();
  }, []);

  useEffect(() => {
    if (state?.ok) {
      onSent();
      onClose();
    }
  }, [state?.ok, onSent, onClose]);

  const failed = state?.error === "EMAIL_FAILED";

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
          <h3 className="font-display text-lg font-bold text-[#111111]" id="send-invoice-dialog-title">
            Send invoice
          </h3>
          <button type="button" onClick={onClose} className="text-[#111111]/40 hover:text-[#111111]/60">
            <span aria-hidden="true">×</span>
            <span className="sr-only">Close</span>
          </button>
        </div>

        <p className="text-sm text-[#6B7280] mb-4">
          Recipient: <span className="font-medium text-[#111111]">{clientName}</span> &lt;{clientEmail}&gt; (read-only)
        </p>

        <form
          ref={formRef}
          action={sendAction}
          className="space-y-3"
          onSubmit={(e) => e.preventDefault()}
        >
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              name="sendEmail"
              type="checkbox"
              defaultChecked={true}
              className="rounded border-[#E5E7EB] text-[#22C55E] focus:ring-[#22C55E] bg-[#F3F4F6]"
            />
            <span className="text-sm font-medium text-[#111111]">Send by email</span>
          </label>

          <div>
            <label className="block text-sm font-medium text-[#111111] mb-1">
              Personal message (optional)
            </label>
            <textarea
              name="message"
              rows={3}
              maxLength={500}
              className="w-full min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all"
              placeholder="Add a short personal note..."
            />
            <p className="text-xs text-[#6B7280] mt-1">Up to 500 characters</p>
          </div>

          <input type="hidden" name="markSentAnyway" value="" />

          <div className="rounded-xl border border-[#E5E7EB] bg-white p-3 mt-3 text-sm">
            <div className="flex justify-between mb-1">
              <span className="text-[#6B7280]">Invoice</span>
              <span className="font-medium text-[#111111]">{invoiceNumber}</span>
            </div>
            <div className="flex justify-between mb-1">
              <span className="text-[#6B7280]">Total</span>
              <span className="font-medium text-[#111111]">{total}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Due date</span>
              <span className="font-medium text-[#111111]">{dueDate}</span>
            </div>
          </div>

          {state?.fieldErrors?.message && (
            <p className="text-sm text-[#D97706]">{state.fieldErrors.message.join(" ")}</p>
          )}

          {failed && (
            <div className="rounded-xl bg-[#D97706]/10 border border-[#D97706]/30 text-[#9A3412] p-3 text-sm mb-3">
              <p className="font-medium mb-1 text-[#9A3412]">The email could not be sent.</p>
              {state.message && <p className="text-xs text-[#9A3412] mb-2">{state.message}</p>}
              <Button
                variant="glass"
                onClick={handleMarkSentAnyway}
                disabled={isPending}
              >
                Mark as sent anyway (I will share it manually)
              </Button>
            </div>
          )}

          <div className="flex justify-end gap-3 mt-4">
            <Button variant="glass" onClick={onClose} disabled={isPending}>
              Cancel
            </Button>
            <Button variant="accent" loading={isPending} type="submit">
              {isPending ? "Sending…" : "Send invoice"}
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
