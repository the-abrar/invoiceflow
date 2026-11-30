// src/lib/email.ts
// Email delivery via Resend.
//
// The Resend client is created lazily (only when an email is actually sent)
// so that builds and tests do not require RESEND_API_KEY.

import { Resend } from "resend";
import {
  renderInvoiceEmailHtml,
  renderInvoiceEmailText,
  invoiceEmailSubject,
  type InvoiceEmailData,
} from "@/lib/email-templates";

let resendClient: Resend | null = null;

function getResendClient(): Resend | null {
  if (resendClient) {
    return resendClient;
  }
  if (!process.env.RESEND_API_KEY) {
    return null;
  }
  resendClient = new Resend(process.env.RESEND_API_KEY);
  return resendClient;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export type EmailResult = { ok: true; skipped?: true } | { ok: false; error: string };

export interface SendInviteEmailInput {
  to: string;
  orgName: string;
  inviterName: string;
  role: string;
  link: string;
}

/**
 * Sends an invitation email. Never throws to the caller and never logs
 * secrets. Returns { ok: true } on success or { ok: false, error } on failure.
 */
export async function sendInviteEmail(input: SendInviteEmailInput): Promise<EmailResult> {
  const { to, orgName, inviterName, role, link } = input;
  const client = getResendClient();
  if (!client) {
    return { ok: false, error: "RESEND_API_KEY is not configured" };
  }

  const from = process.env.EMAIL_FROM ?? "InvoiceFlow <onboarding@resend.dev>";
  const safeOrgName = escapeHtml(orgName);
  const safeInviterName = escapeHtml(inviterName);
  const safeRole = escapeHtml(role);
  const safeLink = escapeHtml(link);

  const html = `
<!DOCTYPE html>
<html>
  <body style="font-family: system-ui, -apple-system, sans-serif; line-height: 1.6; color: #1f2937; margin: 0; padding: 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f3f4f6; padding: 24px;">
      <tr>
        <td align="center">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="background-color: #ffffff; border-radius: 8px; border: 1px solid #e5e7eb;">
            <tr>
              <td style="padding: 32px 24px;">
                <h1 style="font-size: 20px; font-weight: 700; margin: 0 0 16px 0; color: #111827;">
                  You&rsquo;ve been invited to join InvoiceFlow
                </h1>
                <p style="font-size: 16px; margin: 0 0 16px 0;">
                  <strong>${safeInviterName}</strong> invited you to join <strong>${safeOrgName}</strong> on InvoiceFlow as a <strong>${safeRole}</strong>.
                </p>
                <p style="font-size: 16px; margin: 0 0 24px 0;">
                  Accept the invitation to get started:
                </p>
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td align="center">
                      <a href="${safeLink}" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 6px; font-size: 16px; font-weight: 600; padding: 12px 24px;">
                        Accept invitation
                      </a>
                    </td>
                  </tr>
                </table>
                <p style="font-size: 14px; color: #6b7280; margin: 24px 0 0 0; border-top: 1px solid #e5e7eb; padding-top: 16px;">
                  If the button does not work, copy and paste this link into your browser:<br>
                  <a href="${safeLink}" style="color: #2563eb; word-break: break-all;">${safeLink}</a>
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`.trim();

  const text = [
    `You've been invited to join InvoiceFlow`,
    ``,
    `${safeInviterName} invited you to join ${safeOrgName} on InvoiceFlow as a ${safeRole}.`,
    ``,
    `Accept the invitation: ${link}`,
    ``,
    "If you did not expect this invitation, you can safely ignore this email.",
  ].join("\n");

  try {
    await client.emails.send({
      from,
      to,
      subject: `${safeInviterName} invited you to join ${safeOrgName} on InvoiceFlow`,
      html,
      text,
    });
    return { ok: true };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `Failed to send email: ${message}` };
  }
}

/**
 * Sends an invoice email to the stored client address. The recipient is always
 * the stored client email (loaded server-side by the caller) and is never
 * accepted from the form. Totals are recomputed server-side and passed in as
 * integer minor units. Never throws; never logs secrets or full bodies.
 *
 * In development with an empty RESEND_API_KEY, sending is skipped and
 * { ok: true, skipped: true } is returned.
 */
export async function sendInvoiceEmail(input: InvoiceEmailData): Promise<EmailResult> {
  const client = getResendClient();
  if (!client) {
    if (process.env.NODE_ENV === "development") {
      return { ok: true, skipped: true };
    }
    return { ok: false, error: "RESEND_API_KEY is not configured" };
  }

  const from = process.env.EMAIL_FROM ?? "InvoiceFlow <onboarding@resend.dev>";
  const replyTo = input.replyTo;

  let html: string;
  let text: string;
  try {
    html = renderInvoiceEmailHtml(input);
    text = renderInvoiceEmailText(input);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `Failed to render email: ${message}` };
  }

  try {
    await client.emails.send({
      from,
      to: input.to,
      replyTo,
      subject: invoiceEmailSubject(input),
      html,
      text,
    });
    return { ok: true };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: `Failed to send email: ${message}` };
  }
}
