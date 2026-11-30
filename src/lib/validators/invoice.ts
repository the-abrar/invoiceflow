// src/lib/validators/invoice.ts
// Zod validation for invoices and line items, shared client + server.
// Money amounts are integer minor units; the form posts human-readable strings
// that are converted by `parseInvoiceFormData` using `parseMoneyToMinor` /
// `parsePercentToBps` (no floating point math).

import { z } from "zod";
import {
  type Currency,
  MAX_ITEMS,
  MAX_QUANTITY,
  MAX_UNIT_AMOUNT,
  MAX_VAT_BPS,
  calcTotals,
  formatMoney,
  isCurrency,
  parseDateOnly,
  parseMoneyToMinor,
  parsePercentToBps,
} from "@/lib/money";

const emptyToUndefined = (value: unknown): unknown =>
  value === "" || value == null ? undefined : value;

const invoiceItemSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "Description is required")
    .max(200, "Description must be at most 200 characters"),
  quantity: z
    .number()
    .int("Quantity must be a whole number")
    .min(1, "Quantity must be at least 1")
    .max(MAX_QUANTITY, `Quantity must be at most ${MAX_QUANTITY}`),
  unitAmount: z
    .number()
    .int("Unit amount must be a whole number")
    .min(0, "Unit amount cannot be negative")
    .max(MAX_UNIT_AMOUNT, `Unit amount must be at most ${formatMoney(MAX_UNIT_AMOUNT, "GBP")}`),
});

export type InvoiceItemInput = z.infer<typeof invoiceItemSchema>;

const invoiceSchema = z
  .object({
    clientId: z.string().trim().min(1, "Client is required"),
    currency: z.enum(["GBP", "USD", "EUR"] as const),
    vatBps: z
      .number()
      .int("VAT must be a whole number of basis points")
      .min(0, "VAT cannot be negative")
      .max(MAX_VAT_BPS, "VAT must be at most 100%"),
    issueDate: z.string().refine((d) => parseDateOnly(d) != null, "Invalid issue date"),
    dueDate: z.string().refine((d) => parseDateOnly(d) != null, "Invalid due date"),
    notes: z.preprocess(emptyToUndefined, z.string().trim().max(1000, "Notes must be at most 1000 characters").optional()),
    items: z
      .array(invoiceItemSchema)
      .min(1, "Add at least one line item")
      .max(MAX_ITEMS, `Maximum ${MAX_ITEMS} line items`),
  })
  .refine(
    (data) => {
      const issue = parseDateOnly(data.issueDate);
      const due = parseDateOnly(data.dueDate);
      return issue != null && due != null && due.getTime() >= issue.getTime();
    },
    { message: "Due date must be on or after the issue date", path: ["dueDate"] }
  )
  .refine(
    (data) => calcTotals(data.items, data.vatBps).subtotal > 0,
    { message: "Subtotal must be greater than zero", path: ["items"] }
  );

export type InvoiceInput = z.infer<typeof invoiceSchema>;

// ---- Form data parsing (server actions) ----

export type InvoiceFormItem = {
  description: string;
  quantity: number;
  unitAmount: number; // minor units
};

export type InvoiceFormData = {
  clientId: string;
  currency: Currency;
  vatBps: number;
  issueDate: string;
  dueDate: string;
  notes: string | undefined;
  items: InvoiceFormItem[];
};

export type ParseInvoiceFormDataResult =
  | { ok: true; data: InvoiceFormData }
  | { ok: false; fieldErrors: Record<string, string[]> };

function addError(fieldErrors: Record<string, string[]>, path: string, message: string): void {
  if (!fieldErrors[path]) fieldErrors[path] = [];
  fieldErrors[path].push(message);
}

function parseQuantity(value: unknown): { ok: true; quantity: number } | { ok: false; error: string } {
  if (typeof value === "boolean" || value === null || value === undefined) {
    return { ok: false, error: "Quantity must be a whole number" };
  }
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    return { ok: false, error: "Quantity must be a whole number" };
  }
  return { ok: true, quantity: n };
}

// Parses a `FormData` submission into `InvoiceFormData`, collecting field-level
// errors (including per-item errors such as `items.2.unitAmount`). Never
// throws on bad JSON.
export function parseInvoiceFormData(formData: FormData): ParseInvoiceFormDataResult {
  const fieldErrors: Record<string, string[]> = {};

  const clientId = (formData.get("clientId") ?? "").toString().trim();
  const currency = (formData.get("currency") ?? "").toString().trim();
  const vatBpsStr = (formData.get("vatBps") ?? "").toString().trim();
  const issueDate = (formData.get("issueDate") ?? "").toString().trim();
  const dueDate = (formData.get("dueDate") ?? "").toString().trim();
  const notesRaw = (formData.get("notes") ?? "").toString().trim();
  const notes = notesRaw.length > 0 ? notesRaw : undefined;
  const itemsRaw = (formData.get("items") ?? "").toString().trim();

  // Parse the single hidden JSON items field.
  let rawItems: { description: unknown; quantity: unknown; unitAmountStr: unknown }[] = [];
  let itemsParseError = false;
  if (itemsRaw.length > 0) {
    try {
      const parsed = JSON.parse(itemsRaw);
      if (!Array.isArray(parsed)) {
        throw new Error("items is not an array");
      }
      rawItems = parsed as { description: unknown; quantity: unknown; unitAmountStr: unknown }[];
    } catch {
      fieldErrors.items = ["Invalid line items"];
      itemsParseError = true;
    }
  }

  const items: InvoiceFormItem[] = [];
  if (!itemsParseError) {
    if (rawItems.length === 0) {
      fieldErrors.items = ["Add at least one line item"];
    } else {
      for (let i = 0; i < rawItems.length; i++) {
        const it = rawItems[i];
        const prefix = `items.${i}`;
        const description = String(it.description ?? "").trim();

        const quantityResult = parseQuantity(it.quantity);
        let quantity: number | null = null;
        if (!quantityResult.ok) {
          addError(fieldErrors, `${prefix}.quantity`, quantityResult.error);
        } else {
          quantity = quantityResult.quantity;
          if (quantity < 1) addError(fieldErrors, `${prefix}.quantity`, "Quantity must be at least 1");
          if (quantity > MAX_QUANTITY) addError(fieldErrors, `${prefix}.quantity`, `Quantity must be at most ${MAX_QUANTITY}`);
        }

        const unitAmountStr = String(it.unitAmountStr ?? "").trim();
        const unitAmountResult = parseMoneyToMinor(unitAmountStr);
        let unitAmount: number | null = null;
        if (!unitAmountResult.ok) {
          addError(fieldErrors, `${prefix}.unitAmount`, unitAmountResult.error);
        } else {
          unitAmount = unitAmountResult.minor;
        }

        if (description.length === 0) {
          addError(fieldErrors, `${prefix}.description`, "Description is required");
        } else if (description.length > 200) {
          addError(fieldErrors, `${prefix}.description`, "Description must be at most 200 characters");
        }

        if (description.length > 0 && quantity != null && unitAmount != null) {
          items.push({ description, quantity, unitAmount });
        }
      }
    }
  }

  const vatResult = parsePercentToBps(vatBpsStr);
  let vatBps: number | null = null;
  if (!vatResult.ok) {
    addError(fieldErrors, "vatBps", vatResult.error);
  } else {
    vatBps = vatResult.bps;
  }

  if (!isCurrency(currency)) {
    addError(fieldErrors, "currency", "Invalid currency");
  }
  if (!parseDateOnly(issueDate)) {
    addError(fieldErrors, "issueDate", "Invalid issue date");
  }
  if (!parseDateOnly(dueDate)) {
    addError(fieldErrors, "dueDate", "Invalid due date");
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }

  return {
    ok: true,
    data: {
      clientId,
      currency: currency as Currency,
      vatBps: vatBps!,
      issueDate,
      dueDate,
      notes,
      items,
    },
  };
}

// Validates parsed form data with `invoiceSchema` and returns field-level
// errors (merging Zod refinement errors such as "due date" / "subtotal").
export function validateInvoiceFormData(data: InvoiceFormData): { ok: true; data: InvoiceInput } | { ok: false; fieldErrors: Record<string, string[]> } {
  const result = invoiceSchema.safeParse(data);
  if (result.success) return { ok: true, data: result.data };
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const path = issue.path.length > 0 ? issue.path.join(".") : "form";
    if (!fieldErrors[path]) fieldErrors[path] = [];
    fieldErrors[path].push(issue.message);
  }
  return { ok: false, fieldErrors };
}

export { invoiceSchema, invoiceItemSchema };
export type { Currency };
