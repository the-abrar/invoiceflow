import { describe, it, expect } from "vitest";
import {
  renderInvoiceEmailHtml,
  renderInvoiceEmailText,
  invoiceEmailSubject,
  PUBLIC_INVOICE_LINK_ENABLED,
  type InvoiceEmailData,
} from "@/lib/email-templates";
import { formatMoney } from "@/lib/money";

const base: InvoiceEmailData = {
  to: "client@example.com",
  fromName: "Sender One",
  replyTo: "sender@example.com",
  orgName: "Acme Corp",
  invoiceNumber: "INV-0012",
  publicId: "abc123",
  issueDate: "2026-01-10",
  dueDate: "2026-01-31",
  currency: "GBP",
  items: [
    { description: "Consulting", quantity: 2, unitAmount: 5000, lineTotal: 10000 },
    { description: "License", quantity: 1, unitAmount: 3333, lineTotal: 3333 },
  ],
  subtotal: 13333,
  vat: 2667,
  total: 16000,
};

describe("invoiceEmailSubject", () => {
  it("builds the subject from the invoice number and org name", () => {
    expect(invoiceEmailSubject(base)).toBe("Invoice INV-0012 from Acme Corp");
  });
});

describe("renderInvoiceEmailHtml", () => {
  it("escapes HTML in dynamic values", () => {
    const data = { ...base, orgName: "<script>alert(1)</script>", items: [{ ...base.items[0], description: "<img src=x onerror=1>" }] };
    const html = renderInvoiceEmailHtml(data);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=1&gt;");
  });

  it("escapes client name, notes and message", () => {
    const data = {
      ...base,
      notes: "Notes <b>bold</b>",
      message: "Hello <script>evil</script>",
    };
    const html = renderInvoiceEmailHtml(data);
    expect(html).toContain("Notes &lt;b&gt;bold&lt;/b&gt;");
    expect(html).toContain("Hello &lt;script&gt;evil&lt;/script&gt;");
  });

  it("renders amounts with formatMoney", () => {
    const html = renderInvoiceEmailHtml(base);
    expect(html).toContain(formatMoney(10000, "GBP"));
    expect(html).toContain(formatMoney(16000, "GBP"));
    expect(html).toContain(formatMoney(13333, "GBP"));
    expect(html).toContain(formatMoney(2667, "GBP"));
  });

  it("includes the due date prominently", () => {
    const html = renderInvoiceEmailHtml(base);
    expect(html).toContain(base.dueDate);
    expect(html).toContain("Due date");
  });

  it("includes the public link when the flag is true", () => {
    expect(PUBLIC_INVOICE_LINK_ENABLED).toBe(true);
    const html = renderInvoiceEmailHtml(base);
    expect(html).toContain("/invoice/");
    expect(html).toContain(base.publicId);
    expect(html).toContain("View invoice online");
  });

  it("includes the optional message above the table", () => {
    const data = { ...base, message: "Please pay promptly" };
    const html = renderInvoiceEmailHtml(data);
    expect(html).toContain("Please pay promptly");
  });
});

describe("renderInvoiceEmailText", () => {
  it("contains the invoice number, due date and total", () => {
    const text = renderInvoiceEmailText(base);
    expect(text).toContain(base.invoiceNumber);
    expect(text).toContain(base.dueDate);
    expect(text).toContain(formatMoney(base.total, base.currency));
    expect(text).toContain("Total:");
  });

  it("includes the link in plain text when the flag is true", () => {
    const text = renderInvoiceEmailText(base);
    expect(text).toContain("/invoice/");
    expect(text).toContain(base.publicId);
    expect(text).toContain("View invoice:");
  });
});
