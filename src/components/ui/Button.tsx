"use client";

// src/components/ui/Button.tsx
// Reusable, brand-aligned button used consistently across the entire app.
// All variants carry explicit display/padding/min-height/white-space so buttons
// never shrink-wrap tightly around their text.

import * as React from "react";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "accent" | "glass" | "danger";
  loading?: boolean;
}

const BASE =
  "inline-flex items-center justify-center gap-2 min-h-[40px] rounded-xl text-sm font-medium whitespace-nowrap transition-all active:scale-[0.99] cursor-pointer disabled:opacity-50 disabled:pointer-events-none";

const VARIANTS: Record<string, string> = {
  primary:
    "px-5 py-2.5 bg-[#111111] text-white hover:bg-[#262626] shadow-sm",
  accent:
    "px-5 py-2.5 bg-[#22C55E] text-[#111111] hover:bg-[#16A34A] shadow-sm",
  glass:
    "min-h-[38px] px-4 py-2 bg-white text-[#111111] border border-[#E5E7EB] hover:bg-[#F3F4F6] hover:text-[#111111] shadow-[0_1px_2px_rgba(0,0,0,0.03)]",
  danger:
    "px-4 py-2 bg-[#FEE2E2] hover:bg-[#FECACA] text-[#991B1B] border border-[#FCA5A5]",
};

export function Button({
  children,
  variant = "primary",
  loading = false,
  className = "",
  disabled,
  ...props
}: ButtonProps) {
  const isDisabled = loading || disabled;

  return (
    <button
      type="button"
      disabled={isDisabled}
      className={`${BASE} ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {loading ? (
        <span className="flex items-center gap-2">
          {children}
          <span className="animate-spin">↻</span>
        </span>
      ) : (
        children
      )}
    </button>
  );
}

Button.displayName = "Button";
