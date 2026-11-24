"use client";

// src/app/dashboard/[orgSlug]/clients/client-delete-dialog.tsx
// Accessible delete confirmation dialog. Escape closes, buttons are labelled,
// and the delete button shows a pending state.

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteClientAction } from "./actions";

interface ClientDeleteDialogProps {
  orgSlug: string;
  clientId: string;
  clientName: string;
  open: boolean;
  onClose: () => void;
}

export function ClientDeleteDialog({ orgSlug, clientId, clientName, open, onClose }: ClientDeleteDialogProps) {
  const [state, deleteAction, isPending] = useActionState(
    () => deleteClientAction(orgSlug, clientId),
    null
  );

  const router = useRouter();
  const redirected = useRef(false);

  useEffect(() => {
    if (state?.ok && !redirected.current) {
      redirected.current = true;
      router.push(`/dashboard/${orgSlug}/clients?deleted=1`);
      router.refresh();
    }
  }, [state?.ok, router, orgSlug]);

  if (!open) return null;

  return (
    <dialog
      className="fixed inset-0 z-50 flex items-center justify-center"
      onCancel={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="bg-white p-6 rounded-lg shadow-xl border border-gray-200 w-full max-w-md mx-4">
        <h3 className="text-lg font-bold text-gray-800 mb-2">Delete client</h3>
        <p className="text-gray-600 mb-4">
          Are you sure you want to delete <span className="font-medium">&quot;{clientName}&quot;</span>? This cannot be undone.
        </p>

        {state?.error === "HAS_INVOICES" && (
          <p className="text-sm text-red-600 mb-4">{state.message}</p>
        )}
        {state?.error && state?.error !== "HAS_INVOICES" && (
          <p className="text-sm text-red-600 mb-4">{state.message ?? "Failed to delete the client."}</p>
        )}

        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md transition-colors">
            Cancel
          </button>
          <form action={deleteAction}>
            <button
              type="submit"
              disabled={isPending}
              className="px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
            >
              {isPending ? "Deleting..." : "Delete client"}
            </button>
          </form>
        </div>
      </div>
    </dialog>
  );
}

interface ClientDeleteTriggerProps {
  orgSlug: string;
  clientId: string;
  clientName: string;
}

export function ClientDeleteTrigger({ orgSlug, clientId, clientName }: ClientDeleteTriggerProps) {
  const [open, setOpen] = useState<boolean>(() => false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="text-sm text-red-600 hover:underline">
        Delete client
      </button>
      <ClientDeleteDialog orgSlug={orgSlug} clientId={clientId} clientName={clientName} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
