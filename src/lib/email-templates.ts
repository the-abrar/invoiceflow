// src/lib/email-templates.ts
// Pure rendering for the invoice email. No Resend, no network, no secrets.
// All dynamic values are HTML-escaped. Amounts use formatMoney (integer minor
// units, no floats).

import { formatMoney, type Currency } from "@/lib/money";

// When false the email contains NO link to the invoice (the public invoice
// page arrives on Day 12). When true it would include a signed public link.
export const PUBLIC_INVOICE_LINK_ENABLED = false;

const PUBLIC_LINK_PATH = "/invoice/";

export interface InvoiceLine {
  description: string;
  quantity: number;
  unitAmount: number; // minor units
  lineTotal: number; // minor units
}

export interface InvoiceEmailData {
  to: string;
  fromName: string;
  replyTo: string;
  orgName: string;
  invoiceNumber: string; // e.g. "INV-0012"
  publicId?: string;
  issueDate: string; // "YYYY-MM-DD"
  dueDate: string; // "YYYY-MM-DD"
  currency: Currency;
  items: InvoiceLine[];
  subtotal: number; // minor units
  vat: number; // minor units
  total: number; // minor units
  notes?: string | null;
  message?: string | null;
}

function escapeHtml(value: unknown): string {
  if (value == null) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function money(minor: number, currency: Currency): string {
  return formatMoney(minor, currency);
}

function publicLink(data: InvoiceEmailData): string | null {
  if (!PUBLIC_INVOICE_LINK_ENABLED || !data.publicId) {
    return null;
  }
  const base = (typeof process !== "undefined" && process.env.AUTH_URL) || "";
  return `${base.replace(/\/$/, "")}${PUBLIC_LINK_PATH}${escapeHtml(data.publicId)}`;
}

export function invoiceEmailSubject(data: InvoiceEmailData): string {
  return `Invoice ${escapeHtml(data.invoiceNumber)} from ${escapeHtml(data.orgName)}`;
}

export function renderInvoiceEmailHtml(data: InvoiceEmailData): string {
  const link = publicLink(data);
  const safeOrgName = escapeHtml(data.orgName);
  const safeInvoiceNumber = escapeHtml(data.invoiceNumber);
  const safeIssueDate = escapeHtml(data.issueDate);
  const safeDueDate = escapeHtml(data.dueDate);
  const safeMessage = data.message ? escapeHtml(data.message) : null;
  const safeNotes = data.notes ? escapeHtml(data.notes) : null;
  const safeFromName = escapeHtml(data.fromName);
  const safeReplyTo = escapeHtml(data.replyTo);

  const itemsHtml = data.items
    .map(
      (it) => `
      <tr>
        <td class="cell" style="text-align:left;">${escapeHtml(it.description)}</td>
        <td class="cell" style="text-align:right;">${it.quantity}</td>
        <td class="cell" style="text-align:right;">${money(it.unitAmount, data.currency)}</td>
        <td class="cell" style="text-align:right;">${money(it.lineTotal, data.currency)}</td>
      </tr>
    `
    )
    .join("");

  const linkHtml = link
    ? `
    <tr>
      <td class="cell" style="text-align:center; padding: 20px 0;">
        <a href="${link}" class="button">View invoice online</a>
      </td>
    </tr>`
    : "";

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeInvoiceNumber} - ${safeOrgName}</title>
</head>
<body style="margin:0; padding:0; background:#f3f4f6; font-family: system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color:#1f2937; line-height:1.6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6; padding:24px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px; background:#ffffff; border-radius:8px; border:1px solid #e5e7eb;">
          <tr>
            <td style="padding:32px 24px; border-bottom:1px solid #e5e7eb;">
              <div style="display:flex; align-items:center; justify-content:space-between;">
                <div>
                  <div style="font-size:12px; text-transform:uppercase; letter-spacing:0.08em; color:#6b7280; font-weight:700;">InvoiceFlow</div>
                  <div style="font-size:22px; font-weight:800; color:#111827; margin-top:4px;">Invoice ${safeInvoiceNumber}</div>
                </div>
                <div style="text-align:right;">
                  <div style="font-size:13px; color:#6b7280;">From ${safeOrgName}</div>
                </div>
              </div>
            </td>
          </tr>

          <tr>
            <td style="padding:24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="width:50%; vertical-align:top; padding-right:16px;">
                    <div style="font-size:12px; text-transform:uppercase; letter-spacing:0.08em; color:#6b7280; font-weight:700; margin-bottom:8px;">Bill to</div>
                    <div style="font-size:16px; font-weight:600; color:#111827;">${safeOrgName} Client</div>
                    <div style="font-size:14px; color:#6b7280; margin-top:4px;">${escapeHtml(data.to)}</div>
                  </td>
                  <td style="width:50%; vertical-align:top; padding-left:16px;">
                    <div style="font-size:12px; text-transform:uppercase; letter-spacing:0.08em; color:#6b7280; font-weight:700; margin-bottom:8px;">Dates</div>
                    <div style="font-size:14px; color:#374151;"><span style="font-weight:600;">Issue date:</span> ${safeIssueDate}</div>
                    <div style="font-size:14px; color:#374151; margin-top:6px;"><span style="font-weight:600; color:#b91c1c;">Due date:</span> <span style="font-weight:700; color:#b91c1c;">${safeDueDate}</span></div>
                  </td>
                </tr>
              </table>
              ${safeMessage ? `<div style="margin-top:24px; padding:16px; background:#fef3c7; border-radius:6px; border:1px solid #fcd34d; font-size:14px; color:#92400c;">${safeMessage}</div>` : ""}
            </td>
          </tr>

          <tr>
            <td style="padding:0 24px 16px 24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
                <thead>
                  <tr>
                    <th class="cell" style="text-align:left; padding:12px 8px; font-size:12px; text-transform:uppercase; letter-spacing:0.08em; font-weight:700; color:#6b7280; border-bottom:2px solid #e5e7eb;">Description</th>
                    <th class="cell" style="text-align:right; padding:12px 8px; font-size:12px; text-transform:uppercase; letter-spacing:0.08em; font-weight:700; color:#6b7280; border-bottom:2px solid #e5e7eb;">Qty</th>
                    <th class="cell" style="text-align:right; padding:12px 8px; font-size:12px; text-transform:uppercase; letter-spacing:0.08em; font-weight:700; color:#6b7280; border-bottom:2px solid #e5e7eb;">Unit price</th>
                    <th class="cell" style="text-align:right; padding:12px 8px; font-size:12px; text-transform:uppercase; letter-spacing:0.08em; font-weight:700; color:#6b7280; border-bottom:2px solid #e5e7eb;">Total</th>
                  </tr>
                </thead>
                <tbody>
                  ${itemsHtml}
                </tbody>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:0 24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse; margin-top:16px;">
                <tr>
                  <td class="cell" style="text-align:right; padding:8px 0; font-size:14px; color:#6b7280; border-bottom:1px solid #e5e7eb;">Subtotal</td>
                  <td class="cell" style="text-align:right; padding:8px 0; font-size:14px; font-weight:600; color:#111827; border-bottom:1px solid #e5e7eb;">${money(data.subtotal, data.currency)}</td>
                </tr>
                <tr>
                  <td class="cell" style="text-align:right; padding:8px 0; font-size:14px; color:#6b7280; border-bottom:1px solid #e5e7eb;">VAT</td>
                  <td class="cell" style="text-align:right; padding:8px 0; font-size:14px; font-weight:600; color:#111827; border-bottom:1px solid #e5e7eb;">${money(data.vat, data.currency)}</td>
                </tr>
                <tr>
                  <td class="cell" style="text-align:right; padding:12px 0; font-size:16px; font-weight:800; color:#111827;">Total</td>
                  <td class="cell" style="text-align:right; padding:12px 0; font-size:16px; font-weight:800; color:#111827;">${money(data.total, data.currency)}</td>
                </tr>
              </table>
            </td>
          </tr>

          ${linkHtml}

          ${safeNotes ? `
          <tr>
            <td style="padding:24px 24px 0 24px;">
              <div style="font-size:12px; text-transform:uppercase; letter-spacing:0.08em; color:#6b7280; font-weight:700; margin-bottom:8px;">Notes</div>
              <div style="font-size:14px; color:#374151; white-space:pre-line;">${safeNotes}</div>
            </td>
          </tr>` : ""}

          <tr>
            <td style="padding:24px; border-top:1px solid #e5e7eb;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="text-align:left;">
                    <div style="font-size:12px; color:#6b7280;">Sent by ${safeFromName} via InvoiceFlow</div>
                    <div style="font-size:12px; color:#6b7280;">Reply to: ${safeReplyTo}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderInvoiceEmailText(data: InvoiceEmailData): string {
  const lines: string[] = [];
  lines.push(`InvoiceFlow - Invoice ${data.invoiceNumber}`);
  lines.push("");
  lines.push(`From: ${data.orgName}`);
  lines.push(`To: ${data.to}`);
  lines.push(`Issue date: ${data.issueDate}`);
  lines.push(`Due date: ${data.dueDate}`);
  lines.push("");
  if (data.message) {
    lines.push("Message:");
    lines.push(data.message);
    lines.push("");
  }
  lines.push("Description\tQty\tUnit price\tTotal");
  for (const it of data.items) {
    lines.push(`${it.description}\t${it.quantity}\t${money(it.unitAmount, data.currency)}\t${money(it.lineTotal, data.currency)}`);
  }
  lines.push("");
  lines.push(`Subtotal:\t${money(data.subtotal, data.currency)}`);
  lines.push(`VAT:\t\t${money(data.vat, data.currency)}`);
  lines.push(`Total:\t\t${money(data.total, data.currency)}`);
  if (data.notes) {
    lines.push("");
    lines.push(`Notes: ${data.notes}`);
  }
  lines.push("");
  lines.push(`Sent by ${data.fromName} via InvoiceFlow. Reply to: ${data.replyTo}`);
  if (PUBLIC_INVOICE_LINK_ENABLED && data.publicId) {
    const base = (typeof process !== "undefined" && process.env.AUTH_URL) || "";
    lines.push(`View invoice: ${base.replace(/\/$/, "")}${PUBLIC_LINK_PATH}${data.publicId}`);
  }
  return lines.join("\n");
}
