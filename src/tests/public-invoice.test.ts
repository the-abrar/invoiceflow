import { describe, it, expect } from "vitest";
import {
  isValidPublicId,
  canPayOnline,
  toPublicInvoiceView,
  PUBLIC_MIN_CHARGE,
  PUBLIC_ID_HEX_LEN,
  type PublicInvoiceView,
} from "@/lib/public-invoice";
import { formatMoney } from "@/lib/money";

const baseInvoice = {
  number: 12,
  status: "SENT" as const,
  currency: "GBP",
  vatBps: 2000,
  issueDate: new Date(Date.UTC(2026, 0, 10)),
  dueDate: new Date(Date.UTC(2026, 0, 31)),
  paidAt: null,
  paymentNote: null,
  total: 16000,
  vat: 2667,
  subtotal: 13333,
  client: { name: "Acme Client" },
  org: { name: "Acme Corp" },
  items: [
    { description: "Consulting", quantity: 2, unitAmount: 5000, position: 0 },
    { description: "License", quantity: 1, unitAmount: 3333, position: 1 },
  ],
};

function buildView(overrides: { status?: string; paidAt?: Date | null; total?: number; items?: typeof baseInvoice.items } = {}): PublicInvoiceView {
  return toPublicInvoiceView({
    publicId: "a".repeat(64),
    invoice: { ...baseInvoice, ...overrides },
  });
}

describe("isValidPublicId", () => {
  it("accepts a 64-char lowercase hex string", () => {
    expect(isValidPublicId("a".repeat(64))).toBe(true);
    expect(isValidPublicId("0".repeat(64))).toBe(true);
    expect(isValidPublicId("f".repeat(64))).toBe(true);
  });

  it("rejects non-strings", () => {
    expect(isValidPublicId(null)).toBe(false);
    expect(isValidPublicId(undefined)).toBe(false);
    expect(isValidPublicId(12345)).toBe(false);
    expect(isValidPublicId({})).toBe(false);
  });

  it("rejects wrong length", () => {
    expect(isValidPublicId("a".repeat(63))).toBe(false);
    expect(isValidPublicId("a".repeat(65))).toBe(false);
  });

  it("rejects uppercase hex", () => {
    expect(isValidPublicId("A".repeat(64))).toBe(false);
  });

  it("rejects non-hex characters", () => {
    expect(isValidPublicId("g".repeat(64))).toBe(false);
    expect(isValidPublicId("z".repeat(64))).toBe(false);
  });

  it("rejects empty string", () => {
    expect(isValidPublicId("")).toBe(false);
  });

  it("matches PUBLIC_ID_HEX_LEN = 64", () => {
    expect(PUBLIC_ID_HEX_LEN).toBe(64);
  });
});

describe("PUBLIC_MIN_CHARGE", () => {
  it("is 100 minor units", () => {
    expect(PUBLIC_MIN_CHARGE).toBe(100);
  });
});

describe("canPayOnline", () => {
  it("returns true for SENT invoice above min charge", () => {
    expect(canPayOnline({ status: "SENT", total: 16000 })).toBe(true);
    expect(canPayOnline({ status: "SENT", total: PUBLIC_MIN_CHARGE })).toBe(true);
  });

  it("returns false for non-SENT status", () => {
    expect(canPayOnline({ status: "DRAFT", total: 16000 })).toBe(false);
    expect(canPayOnline({ status: "PAID", total: 16000 })).toBe(false);
    expect(canPayOnline({ status: "OVERDUE", total: 16000 })).toBe(false);
  });

  it("returns false when total below min charge", () => {
    expect(canPayOnline({ status: "SENT", total: PUBLIC_MIN_CHARGE - 1 })).toBe(false);
    expect(canPayOnline({ status: "SENT", total: 0 })).toBe(false);
  });
});

describe("toPublicInvoiceView", () => {
  it("builds a full public view from a SENT invoice", () => {
    const view = buildView();
    expect(view.publicId).toBe("a".repeat(64));
    expect(view.invoiceNumber).toBe("INV-0012");
    expect(view.status).toBe("SENT");
    expect(view.currency).toBe("GBP");
    expect(view.issueDate).toBe("2026-01-10");
    expect(view.dueDate).toBe("2026-01-31");
    expect(view.total).toBe(formatMoney(16000, "GBP"));
    expect(view.vat).toBe(formatMoney(2667, "GBP"));
    expect(view.subtotal).toBe(formatMoney(13333, "GBP"));
    expect(view.paidAt).toBeNull();
    expect(view.paymentNote).toBeNull();
    expect(view.clientName).toBe("Acme Client");
    expect(view.sellerName).toBe("Acme Corp");
    expect(view.canPay).toBe(true);
  });

  it("renders line items sorted by position", () => {
    const view = buildView();
    expect(view.lines).toHaveLength(2);
    expect(view.lines[0].description).toBe("Consulting");
    expect(view.lines[0].quantity).toBe(2);
    expect(view.lines[0].unitAmount).toBe(formatMoney(5000, "GBP"));
    expect(view.lines[0].lineTotal).toBe(formatMoney(10000, "GBP"));
    expect(view.lines[1].description).toBe("License");
    expect(view.lines[1].lineTotal).toBe(formatMoney(3333, "GBP"));
  });

  it("canPay is false for DRAFT invoice", () => {
    const view = buildView({ status: "DRAFT" });
    expect(view.canPay).toBe(false);
  });

  it("canPay is false for PAID invoice", () => {
    const view = buildView({ status: "PAID", paidAt: new Date(Date.UTC(2026, 0, 15)) });
    expect(view.canPay).toBe(false);
    expect(view.paidAt).toBe("2026-01-15T00:00:00.000Z");
  });

  it("canPay is false when total below min charge", () => {
    const view = buildView({ total: 50 });
    expect(view.canPay).toBe(false);
  });

  it("sanitizes control characters in description", () => {
    const view = buildView({
      items: [{ description: "Consulting\x07", quantity: 1, unitAmount: 1000, position: 0 }],
    });
    expect(view.lines[0].description).toBe("Consulting");
  });

  it("sanitizes client and org names", () => {
    const view = toPublicInvoiceView({
      publicId: "b".repeat(64),
      invoice: {
        ...baseInvoice,
        client: { name: "Acme   Client" },
        org: { name: "Acme \u0000Corp" },
      },
    });
    expect(view.clientName).toBe("Acme Client");
    expect(view.sellerName).toBe("Acme Corp");
  });
});
