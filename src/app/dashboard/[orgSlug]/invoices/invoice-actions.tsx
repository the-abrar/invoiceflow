"use client";

// src/app/dashboard/[orgSlug]/invoices/invoice-actions.tsx
// Client component holding the send / mark-paid / revert dialog state and the
// action buttons on the invoice detail page.

import { useActionState, useCallback, useRef, useState } from "react";
import { SendInvoiceDialog } from "./send-invoice-dialog";
import { MarkPaidDialog } from "./mark-paid-dialog";
import { RevertPaidDialog } from "./revert-paid-dialog";
import { InvoiceDeleteDialog } from "./invoice-delete-dialog";
import { resendInvoiceEmailAction, type StatusActionState } from "./status-actions";
import { rotatePublicLinkAction } from "./actions";

interface InvoiceActionsProps {
  orgSlug: string;
  invoiceId: string;
  publicId: string;
  clientName: string;
  clientEmail: string;
  invoiceNumber: string;
  total: string;
  dueDate: string;
  issueDate: string;
  todayInputValue: string;
  isOwner: boolean;
  canSend: boolean;
  canMarkPaid: boolean;
  canRevert: boolean;
  canResend: boolean;
  canEditDelete: boolean;
  downloadPdfUrl: string;
  openPdfUrl: string;
  hasBillingDetails: boolean;
}

export function InvoiceActions({
  orgSlug,
  invoiceId,
  publicId,
  clientName,
  clientEmail,
  invoiceNumber,
  total,
  dueDate,
  issueDate,
  todayInputValue,
  isOwner,
  canSend,
  canMarkPaid,
  canRevert,
  canResend,
  canEditDelete,
  downloadPdfUrl,
  openPdfUrl,
  hasBillingDetails,
}: InvoiceActionsProps) {
  const [sendOpen, setSendOpen] = useState(false);
  const [paidOpen, setPaidOpen] = useState(false);
  const [revertOpen, setRevertOpen] = useState(false);

  const [resendState, resendTrigger, resendPending] = useActionState(
    (prevState: StatusActionState | null | undefined, formData: FormData) =>
      resendInvoiceEmailAction(orgSlug, invoiceId, prevState, formData),
    null
  );
  const resendFormRef = useRef<HTMLFormElement>(null);

  const handleResend = useCallback(() => {
    resendFormRef.current?.requestSubmit();
  }, []);

  return (
    <div className="space-y-6">
      <form ref={resendFormRef} action={resendTrigger} onSubmit={(e) => e.preventDefault()} />

      <div className="flex flex-wrap gap-3">
        {canSend && (
          <button
            type="button"
            onClick={() => setSendOpen(true)}
            className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors text-sm font-medium"
          >
            Send invoice
          </button>
        )}
        {canMarkPaid && (
          <button
            type="button"
            onClick={() => setPaidOpen(true)}
            className="px-4 py-2 bg-green-600 text-white rounded-md hover:bg-green-700 transition-colors text-sm font-medium"
          >
            Mark as paid
          </button>
        )}
        {canResend && (
          <button
            type="button"
            onClick={handleResend}
            disabled={resendPending}
            className="px-4 py-2 text-blue-600 hover:underline text-sm font-medium"
          >
            {resendPending ? "Sending..." : "Resend email"}
          </button>
        )}
        {canRevert && (
          <button
            type="button"
            onClick={() => setRevertOpen(true)}
            className="px-4 py-2 text-red-600 hover:underline text-sm font-medium"
          >
            Mark as unpaid
          </button>
        )}
        <a
          href={downloadPdfUrl}
          download
          className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors text-sm font-medium"
        >
          Download PDF
        </a>
        <a
          href={openPdfUrl}
          target="_blank"
          rel="noopener"
          className="px-4 py-2 text-blue-600 hover:underline text-sm font-medium"
        >
          Open PDF
        </a>
      </div>

      {isOwner && (
        <div className="pt-6 border-t border-gray-100">
          <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider mb-4">Share link</h3>
          <p className="text-sm text-gray-500 mb-4">
            Share this public link with your client so they can view and pay
            the invoice online.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              value={`${process.env.NEXT_PUBLIC_BASE_URL ?? ""}/invoice/${publicId}`}
              readOnly
              className="flex-1 px-3 py-2 border border-gray-300 rounded-md text-sm text-gray-900 bg-gray-50"
            />
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(`${process.env.NEXT_PUBLIC_BASE_URL ?? ""}/invoice/${publicId}`);
              }}
              className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors text-sm font-medium"
            >
              Copy
            </button>
            <button
              type="button"
              onClick={() => {
                rotatePublicLinkAction(orgSlug, invoiceId).then((result) => {
                  if (result.ok) {
                    window.location.reload();
                  }
                });
              }}
              className="px-4 py-2 text-red-600 hover:underline text-sm font-medium"
            >
              Rotate link
            </button>
          </div>
          <p className="text-xs text-gray-500 mt-2">
            Rotating creates a new unguessable link; the old link stops working.
          </p>
        </div>
      )}

      {!hasBillingDetails && isOwner && (
        <p className="text-xs text-gray-500">
          Add your business details in <a href={`/dashboard/${orgSlug}/settings`} className="text-blue-600 hover:underline">Settings</a> to show them on the PDF.
        </p>
      )}

      {resendPending && <p className="text-xs text-blue-600">Sending email...</p>}
      {resendState?.error && !resendPending && (
        <p className="text-sm text-red-600">{resendState.message ?? "Failed to resend the email."}</p>
      )}
      {resendState?.ok && !resendPending && (
        <p className="text-sm text-green-600">Invoice re-emailed.</p>
      )}

      {canEditDelete && isOwner && (
        <div className="pt-6 border-t border-gray-100">
          <h3 className="text-sm font-bold text-gray-800 uppercase tracking-wider mb-4">Danger zone</h3>
          <p className="text-sm text-gray-500 mb-4">
            Deleting a draft invoice removes it from this organization.
          </p>
          <InvoiceDeleteDialog
            orgSlug={orgSlug}
            invoiceId={invoiceId}
            invoiceNumber={invoiceNumber}
          />
        </div>
      )}

      <SendInvoiceDialog
        orgSlug={orgSlug}
        invoiceId={invoiceId}
        clientName={clientName}
        clientEmail={clientEmail}
        invoiceNumber={invoiceNumber}
        total={total}
        dueDate={dueDate}
        open={sendOpen}
        onClose={() => setSendOpen(false)}
        onSent={() => setSendOpen(false)}
      />
      <MarkPaidDialog
        orgSlug={orgSlug}
        invoiceId={invoiceId}
        issueDate={issueDate}
        todayInputValue={todayInputValue}
        open={paidOpen}
        onClose={() => setPaidOpen(false)}
        onPaid={() => setPaidOpen(false)}
      />
      <RevertPaidDialog
        orgSlug={orgSlug}
        invoiceId={invoiceId}
        invoiceNumber={invoiceNumber}
        open={revertOpen}
        onClose={() => setRevertOpen(false)}
        onReverted={() => setRevertOpen(false)}
      />
    </div>
  );
}
