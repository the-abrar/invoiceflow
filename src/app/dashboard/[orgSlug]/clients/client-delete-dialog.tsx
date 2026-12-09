"use client";

// src/app/dashboard/[orgSlug]/clients/client-delete-dialog.tsx
// Accessible delete confirmation dialog. Escape closes, buttons are labelled,
// and the delete button shows a pending state.

import { useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteClientAction } from "./actions";
import { Button } from "@/components/ui/Button";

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
      <div className="bg-white border border-[#E5E7EB] shadow-[0_1px_2px_rgba(0,0,0,0.03)] rounded-3xl p-6 w-full max-w-md mx-4">
        <h3 className="font-display text-lg font-bold text-[#111111] mb-2">Delete client</h3>
        <p className="text-[#6B7280] mb-4">
          Are you sure you want to delete <span className="font-medium text-[#111111]">&quot;{clientName}&quot;</span>? This cannot be undone.
        </p>

        {state?.error === "HAS_INVOICES" && (
          <p className="text-sm text-[#D97706] mb-4">{state.message}</p>
        )}
        {state?.error && state?.error !== "HAS_INVOICES" && (
          <p className="text-sm text-[#D97706] mb-4">{state.message ?? "Failed to delete the client."}</p>
        )}

        <div className="flex justify-end gap-3">
          <Button variant="glass" onClick={onClose}>
            Cancel
          </Button>
          <form action={deleteAction}>
            <Button variant="danger" disabled={isPending} type="submit">
              {isPending ? "Deleting…" : "Delete client"}
            </Button>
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
      <button type="button" onClick={() => setOpen(true)} className="text-sm text-[#D97706] hover:underline font-medium">
        Delete client
      </button>
      <ClientDeleteDialog orgSlug={orgSlug} clientId={clientId} clientName={clientName} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
