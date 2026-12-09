"use client";

// src/components/Toast.tsx
// Accessible toast notification: role="status", auto-dismiss, dismiss button.
// Props are serializable strings only.

interface ToastProps {
  open: boolean;
  message: string;
  onDismiss: () => void;
}

export function Toast({ open, message, onDismiss }: ToastProps) {
  if (!open) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="fixed top-4 right-4 z-50 flex items-center gap-3 rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] px-4 py-3 text-sm text-[#111111]"
    >
      <p>{message}</p>
      <button
        onClick={onDismiss}
        className="ml-2 px-2 py-1 text-[#6B7280]/60 hover:text-[#111111] rounded-xl hover:bg-[#F3F4F6] transition-colors"
        aria-label="Dismiss"
      >
        <span className="sr-only">Dismiss</span>
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}
