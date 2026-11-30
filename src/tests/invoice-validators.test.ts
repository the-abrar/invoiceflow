import { describe, it, expect } from "vitest";
import {
  parseInvoiceFormData,
  validateInvoiceFormData,
  invoiceSchema,
  invoiceItemSchema,
  type InvoiceFormData,
  type Currency,
} from "@/lib/validators/invoice";

type RawItem = { description: string; quantity: number; unitAmountStr: string };

function toFormData(data: {
  clientId?: string;
  currency?: Currency;
  vatBps?: number;
  issueDate?: string;
  dueDate?: string;
  notes?: string;
  items?: RawItem[];
  itemsRaw?: string;
}): FormData {
  const fd = new FormData();
  fd.set("clientId", String(data.clientId ?? "c1"));
  fd.set("currency", String(data.currency ?? "GBP"));
  fd.set("vatBps", String(data.vatBps ?? 20));
  fd.set("issueDate", String(data.issueDate ?? "2026-01-10"));
  fd.set("dueDate", String(data.dueDate ?? "2026-01-31"));
  if (data.notes !== undefined) fd.set("notes", data.notes);
  fd.set("items", data.itemsRaw ?? JSON.stringify(data.items ?? []));
  return fd;
}

function item(description: string, quantity: number, unitAmountStr: string): RawItem {
  return { description, quantity, unitAmountStr };
}

describe("invoiceSchema", () => {
  const base: InvoiceFormData = {
    clientId: "c1",
    currency: "GBP",
    vatBps: 2000,
    issueDate: "2026-01-10",
    dueDate: "2026-01-31",
    notes: undefined,
    items: [{ description: "Consulting", quantity: 2, unitAmount: 5000 }],
  };

  it("accepts a valid invoice", () => {
    const result = invoiceSchema.safeParse(base);
    expect(result.success).toBe(true);
  });

  it("rejects missing items", () => {
    const result = invoiceSchema.safeParse({ ...base, items: [] });
    expect(result.success).toBe(false);
  });

  it("rejects 51 items (over MAX_ITEMS)", () => {
    const result = invoiceSchema.safeParse({
      ...base,
      items: Array.from({ length: 51 }, (_, i) => ({ description: `Item ${i}`, quantity: 1, unitAmount: 100 })),
    });
    expect(result.success).toBe(false);
  });

  it("rejects quantity 0", () => {
    const result = invoiceSchema.safeParse({ ...base, items: [{ ...base.items[0], quantity: 0 }] });
    expect(result.success).toBe(false);
  });

  it("rejects quantity 1.5", () => {
    const result = invoiceSchema.safeParse({ ...base, items: [{ ...base.items[0], quantity: 1.5 }] });
    expect(result.success).toBe(false);
  });

  it("rejects negative unit amount", () => {
    const result = invoiceSchema.safeParse({ ...base, items: [{ ...base.items[0], unitAmount: -100 }] });
    expect(result.success).toBe(false);
  });

  it("rejects price with more than the max unit amount", () => {
    const result = invoiceSchema.safeParse({ ...base, items: [{ ...base.items[0], unitAmount: 99_999_999 + 1 }] });
    expect(result.success).toBe(false);
  });

  it("rejects bad currency", () => {
    const result = invoiceSchema.safeParse({ ...base, currency: "JPY" as Currency });
    expect(result.success).toBe(false);
  });

  it("rejects due date before issue date", () => {
    const result = invoiceSchema.safeParse({ ...base, issueDate: "2026-01-31", dueDate: "2026-01-10" });
    expect(result.success).toBe(false);
  });

  it("rejects impossible date (2026-02-30)", () => {
    const result = invoiceSchema.safeParse({ ...base, issueDate: "2026-02-30" });
    expect(result.success).toBe(false);
  });

  it("rejects VAT over 100% (10001 bps)", () => {
    const result = invoiceSchema.safeParse({ ...base, vatBps: 10001 });
    expect(result.success).toBe(false);
  });

  it("rejects notes over 1000 chars", () => {
    const result = invoiceSchema.safeParse({ ...base, notes: "A".repeat(1001) });
    expect(result.success).toBe(false);
  });

  it("rejects zero subtotal", () => {
    const result = invoiceSchema.safeParse({ ...base, items: [{ description: "Free", quantity: 1, unitAmount: 0 }] });
    expect(result.success).toBe(false);
  });

  it("accepts zero VAT", () => {
    const result = invoiceSchema.safeParse({ ...base, vatBps: 0 });
    expect(result.success).toBe(true);
  });

  it("accepts due date equal to issue date", () => {
    const result = invoiceSchema.safeParse({ ...base, dueDate: "2026-01-10" });
    expect(result.success).toBe(true);
  });
});

describe("parseInvoiceFormData", () => {
  it("parses a valid submission", () => {
    const fd = toFormData({
      items: [item("Consulting", 2, "50.00"), item("License", 1, "33.33")],
      vatBps: 20,
    });
    const result = parseInvoiceFormData(fd);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.clientId).toBe("c1");
      expect(result.data.currency).toBe("GBP");
      expect(result.data.vatBps).toBe(2000);
      expect(result.data.items).toEqual([
        { description: "Consulting", quantity: 2, unitAmount: 5000 },
        { description: "License", quantity: 1, unitAmount: 3333 },
      ]);
    }
  });

  it("rejects malformed JSON in items field", () => {
    const fd = toFormData({ itemsRaw: "not-json" });
    const result = parseInvoiceFormData(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.items).toContain("Invalid line items");
  });

  it("rejects non-array items JSON", () => {
    const fd = toFormData({ itemsRaw: JSON.stringify({}) });
    const result = parseInvoiceFormData(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.items).toContain("Invalid line items");
  });

  it("reports per-item unit amount errors (items.2.unitAmount)", () => {
    const fd = toFormData({
      items: [item("A", 1, "10.00"), item("B", 1, "20.00"), item("C", 1, "abc")],
    });
    const result = parseInvoiceFormData(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors["items.2.unitAmount"]).toBeDefined();
    }
  });

  it("rejects price with 3 decimals", () => {
    const fd = toFormData({ items: [item("A", 1, "12.345")] });
    const result = parseInvoiceFormData(fd);
    expect(result.ok).toBe(false);
  });

  it("rejects empty items (no items field)", () => {
    const fd = toFormData({ itemsRaw: "" });
    const result = parseInvoiceFormData(fd);
    expect(result.ok).toBe(false);
  });

  it("rejects bad currency", () => {
    const fd = toFormData({ currency: "JPY" as Currency, items: [item("A", 1, "10.00")] });
    const result = parseInvoiceFormData(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.currency).toBeDefined();
  });

  it("rejects impossible date", () => {
    const fd = toFormData({ issueDate: "2026-02-30" });
    const result = parseInvoiceFormData(fd);
    expect(result.ok).toBe(false);
  });

  it("rejects VAT over 100%", () => {
    const fd = toFormData({ vatBps: 150 }); // 150% -> 15000 bps > 10000
    const result = parseInvoiceFormData(fd);
    expect(result.ok).toBe(false);
  });
});

describe("validateInvoiceFormData", () => {
  it("combines parse + Zod refinement errors", () => {
    const data: InvoiceFormData = {
      clientId: "c1",
      currency: "GBP",
      vatBps: 2000,
      issueDate: "2026-01-31",
      dueDate: "2026-01-10", // before issue
      notes: undefined,
      items: [{ description: "Free", quantity: 1, unitAmount: 0 }], // zero subtotal
    };
    const result = validateInvoiceFormData(data);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.fieldErrors["dueDate"]).toBeDefined();
      expect(result.fieldErrors["items"]).toBeDefined();
    }
  });

  it("invoiceItemSchema rejects description over 200 chars", () => {
    const result = invoiceItemSchema.safeParse({ description: "A".repeat(201), quantity: 1, unitAmount: 100 });
    expect(result.success).toBe(false);
  });
});
