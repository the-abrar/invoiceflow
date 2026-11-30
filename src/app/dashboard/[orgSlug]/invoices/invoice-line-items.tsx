"use client";

// src/app/dashboard/[orgSlug]/invoices/invoice-line-items.tsx
// Editable line items for the invoice form. Extracted into its own component
// to keep the form's JSX simple.

import { useCallback } from "react";
import { FormField } from "@/components/FormField";
import { formatMoney, parseMoneyToMinor } from "@/lib/money";
import type { Currency } from "@/lib/money";

type LineItem = {
  id: string;
  description: string;
  quantity: number;
  unitAmountStr: string; // major units as typed by the user
};

interface InvoiceLineItemsProps {
  items: LineItem[];
  currency: Currency;
  fieldErrors: Record<string, string[]>;
  isPending: boolean;
  onChange: (id: string, patch: Partial<LineItem>) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
}

const fieldError = (fieldErrors: Record<string, string[]>, path: string) =>
  fieldErrors[path];

const lineTotalMinor = (it: LineItem) => {
  const parsed = parseMoneyToMinor(it.unitAmountStr);
  return (parsed.ok ? parsed.minor : 0) * it.quantity;
};

export function InvoiceLineItems({
  items,
  currency,
  fieldErrors,
  isPending,
  onChange,
  onAdd,
  onRemove,
}: InvoiceLineItemsProps) {
  const updateItem = useCallback(
    (id: string, patch: Partial<LineItem>) => {
      onChange(id, patch);
    },
    [onChange]
  );

  return (
    <div className="border border-gray-200 rounded-lg p-4 mb-6">
      <h3 className="text-sm font-bold text-gray-800 mb-3">Line items</h3>
      <div className="space-y-2">
        {items.map((it, index) => (
          <div key={it.id} className="flex flex-col sm:flex-row gap-2 items-end bg-gray-50 p-3 rounded-md">
            <FormField
              id={`items.${index}.description`}
              label="Description"
              value={it.description}
              onChange={(e) => updateItem(it.id, { description: e.target.value })}
              error={fieldError(fieldErrors, `items.${index}.description`)}
              autoComplete="off"
              placeholder="e.g. Consulting"
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            />
            <FormField
              id={`items.${index}.quantity`}
              label="Qty"
              type="number"
              min="1"
              value={String(it.quantity)}
              onChange={(e) =>
                updateItem(it.id, { quantity: Math.max(1, parseInt(e.target.value, 10) || 1) })
              }
              error={fieldError(fieldErrors, `items.${index}.quantity`)}
              autoComplete="off"
              className="w-full md:w-20"
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            />
            <FormField
              id={`items.${index}.unitAmountStr`}
              label="Unit price"
              type="text"
              value={it.unitAmountStr}
              onChange={(e) => updateItem(it.id, { unitAmountStr: e.target.value })}
              error={fieldError(fieldErrors, `items.${index}.unitAmountStr`)}
              autoComplete="off"
              placeholder="0.00"
              className="w-full md:w-32"
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
            />
            <span className="md:w-20 text-right text-sm text-gray-600 font-mono">
              {formatMoney(lineTotalMinor(it), currency)}
            </span>
            <button
              type="button"
              onClick={() => onRemove(it.id)}
              disabled={items.length <= 1 || isPending}
              className="text-red-600 hover:underline text-sm"
              aria-label={`Remove line item ${index + 1}`}
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={onAdd}
          disabled={items.length >= 50 || isPending}
          className="text-blue-600 hover:underline text-sm mt-2"
        >
          + Add line item
        </button>
      </div>
    </div>
  );
}
