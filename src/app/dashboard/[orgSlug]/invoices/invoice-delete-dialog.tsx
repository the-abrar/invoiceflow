"use client";

// src/app/dashboard/[orgSlug]/invoices/invoice-delete-dialog.tsx
// Accessible delete confirmation dialog for invoices. Escape closes, buttons
// are labelled, and the delete button shows a pending state.

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteInvoiceAction } from "./actions";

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
      <button type="button" onClick={() => setOpen(true)} className="text-red-600 hover:underline text-sm">
        Delete
      </button>
      <dialog
        className="fixed inset-0 z-50 flex items-center justify-center"
        onCancel={() => setOpen(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        <div className="bg-white p-6 rounded-lg shadow-xl border border-gray-200 w-full max-w-md mx-4">
          <h3 className="text-lg font-bold text-gray-800 mb-2">Delete invoice</h3>
          <p className="text-gray-600 mb-4">
            Are you sure you want to delete <span className="font-medium">&quot;{invoiceNumber}&quot;</span>? This cannot be undone.
          </p>

          {state?.error && (
            <p className="text-sm text-red-600 mb-4">{state.message ?? "Failed to delete the invoice."}</p>
          )}

          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors">
              Cancel
            </button>
            <form action={deleteAction}>
              <button
                type="submit"
                disabled={isPending}
                className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
              >
                {isPending ? "Deleting..." : "Delete invoice"}
              </button>
            </form>
          </div>
        </div>
      </dialog>
    </>
  );
}
