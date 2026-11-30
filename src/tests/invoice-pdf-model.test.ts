// src/tests/invoice-pdf-model.test.ts
// Unit tests for the pure invoice PDF model builder. No React, no DB.
import { describe, it, expect } from "vitest";
import { buildInvoicePdfModel } from "@/lib/invoice-pdf-model";
import { calcTotals, formatMoney } from "@/lib/money";

const baseOrg = {
  name: "Acme Ltd",
  legalName: "Acme Trading Limited",
  address: "1 High Street\nLondon\nSW1A 1AA",
  vatNumber: "GB123456789",
  contactEmail: "billing@acme.example.com",
  phone: "+44 20 7946 0000",
};

const baseClient = {
  name: "Client Co",
  email: "accounts@client.example.com",
  vatNumber: "GB987654321",
  address: "2 Client Road\nClient Town",
};

const baseInvoice = (overrides: Partial<Parameters<typeof buildInvoicePdfModel>[0]["invoice"]> = {}) => ({
  number: 12,
  status: "SENT" as const,
  currency: "GBP" as const,
  vatBps: 2000,
  issueDate: new Date(Date.UTC(2026, 0, 15)),
  dueDate: new Date(Date.UTC(2026, 1, 15)),
  paidAt: null,
  paymentNote: null,
  notes: "Please pay within 30 days.",
  items: [
    { description: "Consulting", quantity: 2, unitAmount: 5000, position: 0 },
    { description: "License", quantity: 1, unitAmount: 3333, position: 1 },
  ],
  ...overrides,
});

describe("buildInvoicePdfModel", () => {
  it("recomputes totals from calcTotals (rounding cases)", () => {
    const m = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({ items: [{ description: "X", quantity: 1, unitAmount: 1005, position: 0 }], vatBps: 2000 }),
    });
    expect(calcTotals([{ quantity: 1, unitAmount: 1005 }], 2000)).toEqual({ subtotal: 1005, vat: 201, total: 1206 });
    expect(m.subtotal).toBe(formatMoney(1005, "GBP"));
    expect(m.vat).toBe(formatMoney(201, "GBP"));
    expect(m.total).toBe(formatMoney(1206, "GBP"));

    const m2 = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({ items: [{ description: "Y", quantity: 1, unitAmount: 999, position: 0 }], vatBps: 2000 }),
    });
    expect(calcTotals([{ quantity: 1, unitAmount: 999 }], 2000)).toEqual({ subtotal: 999, vat: 200, total: 1199 });
    expect(m2.subtotal).toBe(formatMoney(999, "GBP"));
    expect(m2.vat).toBe(formatMoney(200, "GBP"));
    expect(m2.total).toBe(formatMoney(1199, "GBP"));
  });

  it("formats GBP / USD / EUR with currency symbols", () => {
    const gbp = buildInvoicePdfModel({ org: baseOrg, client: baseClient, invoice: baseInvoice({ currency: "GBP" }) });
    expect(gbp.total).toBe("£160.00");

    const usd = buildInvoicePdfModel({ org: baseOrg, client: baseClient, invoice: baseInvoice({ currency: "USD" }) });
    expect(usd.total).toContain("$");

    const eur = buildInvoicePdfModel({ org: baseOrg, client: baseClient, invoice: baseInvoice({ currency: "EUR" }) });
    expect(eur.total).toContain("€");
  });

  it("VAT 0% shows VAT (0%) and zero vat amount", () => {
    const m = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({ vatBps: 0 }),
    });
    expect(m.vatLabel).toBe("VAT (0%)");
    expect(m.vat).toBe("£0.00");
    expect(m.total).toBe(m.subtotal);
  });

  it("50 items renders without error", () => {
    const items = Array.from({ length: 50 }, (_, i) => ({
      description: `Item ${i + 1}`,
      quantity: 1,
      unitAmount: 1000,
      position: i,
    }));
    const m = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({ items }),
    });
    expect(m.lines.length).toBe(50);
    expect(m.lines[49].description).toBe("Item 50");
    expect(m.lines[49].lineTotal).toBe("£10.00");
  });

  it("long descriptions are hard-capped", () => {
    const long = "x".repeat(1000);
    const m = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({ items: [{ description: long, quantity: 1, unitAmount: 100, position: 0 }] }),
    });
    expect(m.lines[0].description.length).toBeLessThanOrEqual(500);
  });

  it("strips control characters and zero-width characters from all text", () => {
    const m = buildInvoicePdfModel({
      org: { ...baseOrg, legalName: "A\u0000B\u200bC", name: "Acme Ltd" },
      client: { ...baseClient, email: "X\u001fY\ufeffZ@example.com" },
      invoice: baseInvoice({ items: [{ description: "D\u007fE", quantity: 1, unitAmount: 100, position: 0 }] }),
    });
    expect(m.seller.name).toBe("ABC");
    expect(m.client.email).toBe("XYZ@example.com");
    expect(m.lines[0].description).toBe("DE");
  });

  it("collapses absurd whitespace", () => {
    const m = buildInvoicePdfModel({
      org: { ...baseOrg, legalName: "   Acme    Ltd   ", name: "Acme Ltd" },
      client: { ...baseClient, name: "   Client   Co   " },
      invoice: baseInvoice({ items: [{ description: "  a    b  ", quantity: 1, unitAmount: 100, position: 0 }] }),
    });
    expect(m.seller.name).toBe("Acme Ltd");
    expect(m.client.name).toBe("Client Co");
    expect(m.lines[0].description).toBe("a b");
  });

  it("filename is built only from invoice number and matches the pattern", () => {
    const m1 = buildInvoicePdfModel({ org: baseOrg, client: baseClient, invoice: baseInvoice({ number: 1 }) });
    expect(m1.filename).toBe("INV-0001.pdf");
    expect(/^INV-\d{4,}\.pdf$/.test(m1.filename)).toBe(true);

    const m2 = buildInvoicePdfModel({ org: baseOrg, client: baseClient, invoice: baseInvoice({ number: 12345 }) });
    expect(m2.filename).toBe("INV-12345.pdf");
    expect(/^INV-\d{4,}\.pdf$/.test(m2.filename)).toBe(true);
  });

  it("OVERDUE status via injected now", () => {
    const duePast = new Date(Date.UTC(2026, 0, 10));
    const now = new Date(Date.UTC(2026, 0, 15));
    const m = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({ status: "SENT", dueDate: duePast }),
      now,
    });
    expect(m.status).toBe("OVERDUE");

    const notOverdue = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({ status: "SENT", dueDate: duePast }),
      now: new Date(Date.UTC(2026, 0, 5)),
    });
    expect(notOverdue.status).toBe("SENT");
  });

  it("PAID shows paid date and note", () => {
    const paidAt = new Date(Date.UTC(2026, 1, 20));
    const m = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({ status: "PAID", paidAt, paymentNote: "Bank transfer ref 42" }),
    });
    expect(m.status).toBe("PAID");
    expect(m.paidDate).toBe("20 Feb 2026");
    expect(m.paidNote).toBe("Bank transfer ref 42");
  });

  it("missing optional seller fields do not print undefined or null", () => {
    const m = buildInvoicePdfModel({
      org: { name: "Acme Ltd" },
      client: baseClient,
      invoice: baseInvoice(),
    });
    expect(m.seller.name).toBe("Acme Ltd");
    expect(m.seller.addressLines).toEqual([]);
    expect(m.seller.vatNumber).toBeNull();
    expect(m.seller.contactEmail).toBeNull();
    expect(m.seller.phone).toBeNull();
    // No field value should be the literal string "undefined" or "null".
    const flat = JSON.stringify(m);
    expect(flat).not.toContain('"undefined"');
    expect(flat).not.toContain('"null"');
  });

  it("seller falls back to org name when legalName is unset", () => {
    const m = buildInvoicePdfModel({
      org: { ...baseOrg, legalName: null },
      client: baseClient,
      invoice: baseInvoice(),
    });
    expect(m.seller.name).toBe("Acme Ltd");
  });

  it("address splits into max 5 lines by newline", () => {
    const multi = "Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6";
    const m = buildInvoicePdfModel({
      org: { ...baseOrg, address: multi },
      client: baseClient,
      invoice: baseInvoice(),
    });
    expect(m.seller.addressLines).toEqual(["Line 1", "Line 2", "Line 3", "Line 4", "Line 5"]);
  });

  it("invoice number, issue date and due date are formatted", () => {
    const m = buildInvoicePdfModel({ org: baseOrg, client: baseClient, invoice: baseInvoice() });
    expect(m.invoiceNumber).toBe("INV-0012");
    expect(m.issueDate).toBe("15 Jan 2026");
    expect(m.dueDate).toBe("15 Feb 2026");
  });

  it("lines are in position order with formatted money", () => {
    const m = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({
        items: [
          { description: "Second", quantity: 1, unitAmount: 1000, position: 1 },
          { description: "First", quantity: 3, unitAmount: 250, position: 0 },
        ],
      }),
    });
    expect(m.lines[0].description).toBe("First");
    expect(m.lines[0].quantity).toBe("3");
    expect(m.lines[0].unitPrice).toBe("£2.50");
    expect(m.lines[0].lineTotal).toBe("£7.50");
    expect(m.lines[1].description).toBe("Second");
  });

  it("vat label includes formatted bps", () => {
    const m = buildInvoicePdfModel({ org: baseOrg, client: baseClient, invoice: baseInvoice({ vatBps: 550 }) });
    expect(m.vatLabel).toBe("VAT (5.5%)");
  });

  it("notes are sanitized", () => {
    const m = buildInvoicePdfModel({
      org: baseOrg,
      client: baseClient,
      invoice: baseInvoice({ notes: "Note\u0000with\u200bcontrol" }),
    });
    expect(m.notes).toBe("Notewithcontrol");
  });
});
