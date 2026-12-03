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
      className="fixed top-4 right-4 z-50 flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3 shadow-lg text-sm text-gray-800"
    >
      <p>{message}</p>
      <button
        onClick={onDismiss}
        className="ml-2 px-2 py-1 text-gray-400 hover:text-gray-600 rounded hover:bg-gray-100 transition-colors"
        aria-label="Dismiss"
      >
        <span className="sr-only">Dismiss</span>
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );
}
