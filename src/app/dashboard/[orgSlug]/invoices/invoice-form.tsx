"use client";

// src/app/dashboard/[orgSlug]/invoices/invoice-form.tsx
// Shared create/edit invoice form. Client component that imports the server
// action directly and binds it with serializable props (orgSlug / invoiceId),
// so no function closure crosses the server/client boundary. Money fields are
// controlled so the live totals preview can recompute with the same money.ts
// functions used by the server (labelled "Preview; the server recalculates").
// Money is posted as human-readable strings plus one hidden JSON `items`
// field; the server re-parses and recomputes everything.

import { useActionState, useCallback, useState, useEffect } from "react";
import {
  addDays,
  calcTotals,
  type Currency,
  CURRENCIES,
  formatBps,
  formatMoney,
  minorToInputString,
  parseDateOnly,
  parseMoneyToMinor,
  parsePercentToBps,
  toDateInputValue,
} from "@/lib/money";
import { FormField } from "@/components/FormField";
import { Button } from "@/components/ui/Button";
import { UpgradeModal } from "@/components/UpgradeModal";
import { InvoiceLineItems } from "@/app/dashboard/[orgSlug]/invoices/invoice-line-items";
import { createInvoiceAction, updateInvoiceAction } from "./actions";

type LineItem = {
  id: string;
  description: string;
  quantity: number;
  unitAmountStr: string; // major units as typed by the user
};
type LineItemPatch = { description?: string; quantity?: number; unitAmountStr?: string };

interface InvoiceUsage {
  used: number;
  limit: number | null;
  remaining: number | null;
  period: string;
  resetsOn: Date;
  allowed: boolean;
}

interface InvoiceFormProps {
  mode: "create" | "edit";
  orgSlug: string;
  clients: { id: string; name: string }[];
  defaultCurrency: Currency;
  todayInputValue: string; // toDateInputValue(startOfTodayUTC())
  invoice?: {
    id: string;
    clientId: string;
    currency: Currency;
    vatBps: number;
    issueDate: Date;
    dueDate: Date;
    notes: string | null;
    items: { description: string; quantity: number; unitAmount: number }[];
  } | null;
  usage?: InvoiceUsage;
  role?: "OWNER" | "MEMBER";
}

export function InvoiceForm({
  mode,
  orgSlug,
  clients,
  defaultCurrency,
  todayInputValue,
  invoice,
  usage,
  role = "MEMBER",
}: InvoiceFormProps) {
  const serverAction =
    mode === "create"
      ? createInvoiceAction.bind(null, orgSlug)
      : updateInvoiceAction.bind(null, orgSlug, invoice!.id);

  const [state, formAction, isPending] = useActionState(serverAction, null);
  const [modalOpen, setModalOpen] = useState(false);

  // Open the upgrade modal when the server returns LIMIT_REACHED. The form's
  // React state lives above the modal, so the user's entered data is preserved.
  useEffect(() => {
    if (state?.error === "LIMIT_REACHED") {
      setModalOpen(true);
    }
  }, [state?.error]);

  const isFree = usage && usage.limit !== null;
  const atLimit = isFree && usage.used >= (usage.limit ?? 0);

  const limitHint =
    isFree && usage.limit != null
      ? `You've used ${usage.used} of ${usage.limit} invoices this month.`
      : undefined;

  const isCreate = mode === "create";

  const [items, setItems] = useState<LineItem[]>(
    invoice
      ? invoice.items.map((it, i) => ({
          id: `item-${i}`,
          description: it.description,
          quantity: it.quantity,
          unitAmountStr: minorToInputString(it.unitAmount),
        }))
      : [{ id: "item-0", description: "", quantity: 1, unitAmountStr: "" }]
  );
  const [clientId, setClientId] = useState(invoice?.clientId ?? "");
  const [currency, setCurrency] = useState<Currency>(invoice?.currency ?? defaultCurrency);
  const [vatBpsStr, setVatBpsStr] = useState(invoice ? String(invoice.vatBps / 100) : "20");
  const [issueDate, setIssueDate] = useState(invoice ? toDateInputValue(invoice.issueDate) : todayInputValue);
  const [dueDate, setDueDate] = useState(invoice ? toDateInputValue(invoice.dueDate) : todayInputValue);
  const [notes, setNotes] = useState(invoice?.notes ?? "");

  const vatResult = parsePercentToBps(vatBpsStr);
  const totals = calcTotals(
    items.map((it) => {
      const parsed = parseMoneyToMinor(it.unitAmountStr);
      return { quantity: it.quantity, unitAmount: parsed.ok ? parsed.minor : 0 };
    }),
    vatResult.ok ? vatResult.bps : 0
  );

  const updateItem = useCallback((id: string, patch: LineItemPatch) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  }, []);

  const addItem = useCallback(() => {
    setItems((prev) => [...prev, { id: `item-${Date.now()}`, description: "", quantity: 1, unitAmountStr: "" }]);
  }, []);

  const removeItem = useCallback((id: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.id !== id) : prev));
  }, []);

  const setDueDateFromTerms = useCallback((days: number | null) => {
    if (days === null) return;
    const base = parseDateOnly(issueDate) || new Date();
    setDueDate(toDateInputValue(addDays(base, days)));
  }, [issueDate]);

  const buildFormData = useCallback((): FormData => {
    const fd = new FormData();
    fd.set("clientId", clientId);
    fd.set("currency", currency);
    fd.set("vatBps", vatResult.ok ? String(vatResult.bps) : "0");
    fd.set("issueDate", issueDate);
    fd.set("dueDate", dueDate);
    fd.set("notes", notes);
    const itemsJson = items.map((it) => ({
      description: it.description,
      quantity: it.quantity,
      unitAmountStr: it.unitAmountStr,
    }));
    fd.set("items", JSON.stringify(itemsJson));
    return fd;
  }, [clientId, currency, vatResult, issueDate, dueDate, notes, items]);

  const handleSubmit = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      formAction(buildFormData());
    },
    [formAction, buildFormData]
  );

  const perItemErrors: Record<string, string[]> = state?.fieldErrors ?? {};
  const fieldError = (path: string) => perItemErrors[path];

  if (!clients.length) {
    return null;
  }

  return (
    <>
      {atLimit && (
        <div className="mb-4 rounded-xl bg-[#D97706]/10 border border-[#D97706]/30 text-[#9A3412] p-3 text-sm">
          {limitHint} Upgrade to Pro to create more invoices.
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6">
      <h2 className="font-display text-lg font-bold tracking-tight text-[#111111]">{mode === "create" ? "New invoice" : "Edit invoice"}</h2>

      {state?.ok && state?.message && (
        <p className="text-sm text-[#166534]">{state.message}</p>
      )}
      {state?.fieldErrors?.form && (
        <div className="rounded-xl bg-[#D97706]/10 border border-[#D97706]/30 text-[#9A3412] p-4">
          <p className="text-sm">{state.fieldErrors.form.join(" ")}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="mb-4">
          <label htmlFor="clientId" className="block text-sm font-medium text-foreground mb-1">
            Client
          </label>
          <select
            id="clientId"
            name="clientId"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className={`w-full min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all ${
              fieldError("clientId")?.length ? "border-red-500 focus:ring-red-500/50 focus:border-red-500" : ""
            }`}
          >
            <option value="">Select a client</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {fieldError("clientId")?.length && (
            <p className="mt-1 text-sm text-red-600" role="alert">
              {fieldError("clientId").join(" ")}
            </p>
          )}
        </div>
        <div className="mb-4">
          <label htmlFor="currency" className="block text-sm font-medium text-foreground mb-1">
            Currency
          </label>
          <select
            id="currency"
            name="currency"
            value={currency}
            onChange={(e) => setCurrency(e.target.value as Currency)}
            className={`w-full min-h-[42px] rounded-xl bg-white border-[#E5E7EB] px-3.5 py-2.5 text-sm text-[#111111] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#22C55E]/50 focus:border-[#22C55E] transition-all ${
              fieldError("currency")?.length ? "border-red-500 focus:ring-red-500/50 focus:border-red-500" : ""
            }`}
          >
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {fieldError("currency")?.length && (
            <p className="mt-1 text-sm text-red-600" role="alert">
              {fieldError("currency").join(" ")}
            </p>
          )}
        </div>
        <FormField
          id="vatBps"
          label="VAT rate"
          type="text"
          value={vatBpsStr}
          onChange={(e) => setVatBpsStr(e.target.value)}
          error={fieldError("vatBps")}
          autoComplete="off"
          placeholder="20"
        >
            <div className="flex gap-2 mt-1">
              {[0, 5, 20].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setVatBpsStr(String(pct))}
                  disabled={isPending}
                  className={`px-2.5 py-1 text-xs rounded-xl transition-all ${
                    vatBpsStr === String(pct)
                      ? "bg-[#22C55E] text-[#111111] font-medium shadow-sm"
                      : "bg-[#F3F4F6] text-[#111111] border border-[#E5E7EB] hover:bg-[#F3F4F6] hover:text-[#111111]"
                  }`}
                >
                  {pct}%
                </button>
              ))}
            <span className="text-xs text-foreground/50 self-center">basis points on subtotal</span>
          </div>
        </FormField>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <FormField
          id="issueDate"
          label="Issue date"
          type="date"
          required
          value={issueDate}
          onChange={(e) => {
            setIssueDate(e.target.value);
            setDueDateFromTerms(null);
          }}
          error={fieldError("issueDate")}
        />
        <FormField
          id="dueDate"
          label="Due date"
          type="date"
          required
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          error={fieldError("dueDate")}
        />
      </div>

      <div className="mb-4">
        <label className="block text-sm font-medium text-foreground mb-2">Payment terms</label>
        <div className="flex gap-2">
          <button type="button" onClick={() => setDueDateFromTerms(null)} disabled={isPending} className="px-3.5 py-2 text-xs rounded-xl border border-[#E5E7EB] text-[#111111] bg-[#F3F4F6] transition-all disabled:opacity-60 disabled:pointer-events-none">
            Due on receipt
          </button>
          {[7, 14, 30].map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setDueDateFromTerms(days)}
              disabled={isPending}
              className="px-3.5 py-2 text-xs rounded-xl border border-[#E5E7EB] text-[#111111] bg-[#F3F4F6] transition-all disabled:opacity-60 disabled:pointer-events-none"
            >
              {days} days
            </button>
          ))}
        </div>
        <p className="text-xs text-foreground/50 mt-1">Sets the due date relative to the issue date.</p>
      </div>

      <InvoiceLineItems
        items={items}
        currency={currency}
        fieldErrors={perItemErrors}
        isPending={isPending}
        onChange={updateItem}
        onAdd={addItem}
        onRemove={removeItem}
      />

      <FormField
        id="notes"
        label="Notes"
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        error={fieldError("notes")}
        required={false}
        autoComplete="off"
        placeholder="Optional notes"
        className="h-32"
      />

      <div className="rounded-xl border border-[#E5E7EB] bg-white p-4">
        <h3 className="font-display text-sm font-bold text-[#111111] mb-2">Totals (preview; the server recalculates)</h3>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
          <dt className="text-[#6B7280]">Subtotal</dt>
          <dd className="text-right font-medium text-[#111111]">{formatMoney(totals.subtotal, currency)}</dd>
          <dt className="text-[#6B7280]">VAT ({formatBps(vatResult.ok ? vatResult.bps : 0)})</dt>
          <dd className="text-right font-medium text-[#111111]">{formatMoney(totals.vat, currency)}</dd>
          <dt className="text-[#6B7280]">Total</dt>
          <dd className="text-right font-bold text-[#111111]">{formatMoney(totals.total, currency)}</dd>
        </dl>
      </div>

      <Button variant="accent" loading={isPending} disabled={isPending || atLimit} type="submit">
        {mode === "create" ? "Create invoice" : "Update invoice"}
      </Button>
    </form>

    {isCreate && isFree && modalOpen && (
      <UpgradeModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        orgSlug={orgSlug}
        used={usage.used}
        limit={usage.limit ?? 0}
        role={role}
      />
    )}
    </>
  );
}
