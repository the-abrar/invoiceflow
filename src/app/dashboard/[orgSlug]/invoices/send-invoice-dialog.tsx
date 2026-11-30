"use client";

// src/app/dashboard/[orgSlug]/invoices/send-invoice-dialog.tsx
// Accessible "Send invoice" dialog. Escape closes, labelled controls, pending
// state, no double submit. On EMAIL_FAILED shows an amber notice with a
// "Mark as sent anyway" fallback.

import { useActionState, useCallback, useRef, useEffect } from "react";
import { SubmitButton } from "@/components/FormField";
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
      <div className="bg-white p-6 rounded-xl shadow-xl border border-gray-200 w-full max-w-md mx-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-bold text-gray-800" id="send-invoice-dialog-title">
            Send invoice
          </h3>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <span aria-hidden="true">×</span>
            <span className="sr-only">Close</span>
          </button>
        </div>

        <p className="text-sm text-gray-500 mb-4">
          Recipient: <span className="font-medium">{clientName}</span> &lt;{clientEmail}&gt; (read-only)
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
              className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-sm font-medium text-gray-700">Send by email</span>
          </label>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Personal message (optional)
            </label>
            <textarea
              name="message"
              rows={3}
              maxLength={500}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:outline-none"
              placeholder="Add a short personal note..."
            />
            <p className="text-xs text-gray-500 mt-1">Up to 500 characters</p>
          </div>

          <input type="hidden" name="markSentAnyway" value="" />

          <div className="bg-gray-50 border border-gray-100 rounded-lg p-3 mt-3 text-sm">
            <div className="flex justify-between mb-1">
              <span className="text-gray-600">Invoice</span>
              <span className="font-medium">{invoiceNumber}</span>
            </div>
            <div className="flex justify-between mb-1">
              <span className="text-gray-600">Total</span>
              <span className="font-medium">{total}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-600">Due date</span>
              <span className="font-medium">{dueDate}</span>
            </div>
          </div>

          {state?.fieldErrors?.message && (
            <p className="text-sm text-red-600">{state.fieldErrors.message.join(" ")}</p>
          )}

          {failed && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-sm mb-3">
              <p className="text-amber-800 font-medium mb-1">The email could not be sent.</p>
              {state.message && <p className="text-amber-700 text-xs mb-2">{state.message}</p>}
              <button
                type="button"
                onClick={handleMarkSentAnyway}
                disabled={isPending}
                className="text-xs text-blue-600 hover:underline font-medium"
              >
                Mark as sent anyway (I will share it manually)
              </button>
            </div>
          )}

          <div className="flex justify-end gap-3 mt-4">
            <button type="button" onClick={onClose} disabled={isPending} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors">
              Cancel
            </button>
            <SubmitButton loading={isPending}>
              {isPending ? "Sending..." : "Send invoice"}
            </SubmitButton>
          </div>
        </form>
      </div>
    </dialog>
  );
}
