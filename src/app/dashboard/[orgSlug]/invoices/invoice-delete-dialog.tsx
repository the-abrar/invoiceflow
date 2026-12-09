"use client";

// src/app/dashboard/[orgSlug]/invoices/invoice-delete-dialog.tsx
// Accessible delete confirmation dialog for invoices. Escape closes, buttons
// are labelled, and the delete button shows a pending state.

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteInvoiceAction } from "./actions";
import { Button } from "@/components/ui/Button";

interface InvoiceDeleteDialogProps {
  orgSlug: string;
  invoiceId: string;
  invoiceNumber: string;
}

export function InvoiceDeleteDialog({ orgSlug, invoiceId, invoiceNumber }: InvoiceDeleteDialogProps) {
  const [open, setOpen] = useState<boolean>(() => false);
  const [state, deleteAction, isPending] = useActionState(
    () => deleteInvoiceAction(orgSlug, invoiceId),
    null
  );

  const router = useRouter();
  const redirected = useRef(false);

  useEffect(() => {
    if (state?.ok && !redirected.current) {
      redirected.current = true;
      router.push(`/dashboard/${orgSlug}/invoices?deleted=1`);
      router.refresh();
    }
  }, [state?.ok, router, orgSlug]);

  if (!open) return null;

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-[#D97706] hover:underline font-medium">
        Delete
      </button>
      <dialog
        className="fixed inset-0 z-50 flex items-center justify-center"
        onCancel={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        <div className="bg-white border border-[#E5E7EB] shadow-[0_1px_2px_rgba(0,0,0,0.03)] rounded-3xl p-6 w-full max-w-md mx-4">
          <h3 className="font-display text-lg font-bold text-[#111111] mb-2">Delete invoice</h3>
          <p className="text-[#6B7280] mb-4">
            Are you sure you want to delete <span className="font-medium text-[#111111]">&quot;{invoiceNumber}&quot;</span>? This cannot be undone.
          </p>

          {state?.error && (
            <p className="text-sm text-[#D97706] mb-4">{state.message ?? "Failed to delete the invoice."}</p>
          )}

          <div className="flex justify-end gap-3">
            <Button variant="glass" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <form action={deleteAction}>
              <Button variant="danger" disabled={isPending} type="submit">
                {isPending ? "Deleting…" : "Delete invoice"}
              </Button>
            </form>
          </div>
        </div>
      </dialog>
    </>
  );
}
