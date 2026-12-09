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
import { Button } from "@/components/ui/Button";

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
          <Button variant="primary" onClick={() => setSendOpen(true)}>
            Send invoice
          </Button>
        )}
        {canMarkPaid && (
          <Button variant="accent" onClick={() => setPaidOpen(true)}>
            Mark as paid
          </Button>
        )}
        {canResend && (
          <Button variant="glass" onClick={handleResend} disabled={resendPending}>
            {resendPending ? "Sending…" : "Resend email"}
          </Button>
        )}
        {canRevert && (
          <Button variant="danger" onClick={() => setRevertOpen(true)}>
            Mark as unpaid
          </Button>
        )}
        <a
          href={downloadPdfUrl}
          download
          className="inline-flex items-center justify-center gap-2 min-h-[40px] px-5 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap bg-[#111111] text-white hover:bg-[#262626] active:scale-[0.99] shadow-sm transition-all cursor-pointer"
          aria-label={`Download PDF for ${invoiceNumber}`}
        >
          Download PDF
        </a>
        <a
          href={openPdfUrl}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center justify-center gap-2 min-h-[38px] px-4 py-2 rounded-xl text-sm font-medium whitespace-nowrap bg-[#F3F4F6] text-[#111111] border border-[#E5E7EB] shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all cursor-pointer"
        >
          Open PDF
        </a>
      </div>

      {isOwner && (
        <div className="pt-6 border-t border-[#E5E7EB]">
          <h3 className="font-display text-sm font-bold text-charcoal uppercase tracking-wider mb-4">Share link</h3>
          <p className="text-sm text-foreground/50 mb-4">
            Share this public link with your client so they can view and pay
            the invoice online.
          </p>
            <div className="flex gap-2">
              <input
                type="text"
                value={`${process.env.NEXT_PUBLIC_BASE_URL ?? ""}/invoice/${publicId}`}
                readOnly
                className="flex-1 min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] placeholder:text-[#9CA3AF] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all"
              />
              <Button variant="glass" onClick={() => {
                navigator.clipboard.writeText(`${process.env.NEXT_PUBLIC_BASE_URL ?? ""}/invoice/${publicId}`);
              }}>
                Copy
              </Button>
              <Button variant="danger" onClick={() => {
                rotatePublicLinkAction(orgSlug, invoiceId).then((result) => {
                  if (result.ok) {
                    window.location.reload();
                  }
                });
              }}>
                Rotate link
              </Button>
            </div>
          <p className="text-xs text-foreground/50 mt-2">
            Rotating creates a new unguessable link; the old link stops working.
          </p>
        </div>
      )}

      {!hasBillingDetails && isOwner && (
        <p className="text-xs text-foreground/50">
          Add your business details in <a href={`/dashboard/${orgSlug}/settings`} className="text-sage hover:underline">Settings</a> to show them on the PDF.
        </p>
      )}

      {resendPending &&           <p className="text-xs text-sage">Sending email...</p>}
      {resendState?.error && !resendPending && (
        <p className="text-sm text-red-600">{resendState.message ?? "Failed to resend the email."}</p>
      )}
      {resendState?.ok && !resendPending && (
        <p className="text-sm text-green-600">Invoice re-emailed.</p>
      )}

      {canEditDelete && isOwner && (
        <div className="pt-6 border-t border-[#E5E7EB]">
          <h3 className="font-display text-sm font-bold text-charcoal uppercase tracking-wider mb-4">Danger zone</h3>
          <p className="text-sm text-foreground/50 mb-4">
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
