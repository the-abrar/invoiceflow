// src/lib/validators/status.ts
// Validation for the invoice lifecycle forms (send, mark-paid).
// Pure functions, no Next.js imports, easy to unit-test.

import { parseDateOnly, startOfTodayUTC } from "@/lib/money";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_MESSAGE_LENGTH = 500;
const MAX_PAYMENT_NOTE_LENGTH = 300;

export type SendFormData = {
  sendEmail: boolean;
  message: string | null;
  markSentAnyway: boolean;
};

export type SendFormResult =
  | { ok: true; data: SendFormData }
  | { ok: false; fieldErrors: Record<string, string[]> };

export function validateSendFormData(formData: FormData): SendFormResult {
  const fieldErrors: Record<string, string[]> = {};
  const add = (path: string, message: string): void => {
    if (!fieldErrors[path]) fieldErrors[path] = [];
    fieldErrors[path].push(message);
  };

  const sendEmail = (formData.get("sendEmail") ?? "").toString() === "on";
  const markSentAnyway = (formData.get("markSentAnyway") ?? "").toString() === "true";
  const messageRaw = (formData.get("message") ?? "").toString().trim();
  const message = messageRaw.length > 0 ? messageRaw : null;

  if (message !== null && message.length > MAX_MESSAGE_LENGTH) {
    add("message", `Message must be at most ${MAX_MESSAGE_LENGTH} characters`);
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }
  return { ok: true, data: { sendEmail, message, markSentAnyway } };
}

export type MarkPaidFormData = {
  paidDate: Date; // UTC midnight
  paymentNote: string | null;
};

export type MarkPaidFormResult =
  | { ok: true; data: MarkPaidFormData }
  | { ok: false; fieldErrors: Record<string, string[]> };

export function validateMarkPaidFormData(
  formData: FormData,
  issueDate: Date
): MarkPaidFormResult {
  const fieldErrors: Record<string, string[]> = {};
  const add = (path: string, message: string): void => {
    if (!fieldErrors[path]) fieldErrors[path] = [];
    fieldErrors[path].push(message);
  };

  const today = startOfTodayUTC();
  const paidDateRaw = (formData.get("paidDate") ?? "").toString().trim();
  const paidDate = paidDateRaw.length > 0 ? parseDateOnly(paidDateRaw) : today;

  if (paidDateRaw.length > 0 && paidDate === null) {
    add("paidDate", "Invalid payment date");
  } else if (paidDate !== null) {
    if (paidDate.getTime() > today.getTime()) {
      add("paidDate", "Payment date cannot be in the future");
    }
    if (paidDate.getTime() < issueDate.getTime()) {
      add("paidDate", "Payment date cannot be before the issue date");
    }
  }

  const paymentNoteRaw = (formData.get("paymentNote") ?? "").toString().trim();
  const paymentNote = paymentNoteRaw.length > 0 ? paymentNoteRaw : null;
  if (paymentNote !== null && paymentNote.length > MAX_PAYMENT_NOTE_LENGTH) {
    add("paymentNote", `Note must be at most ${MAX_PAYMENT_NOTE_LENGTH} characters`);
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }
  return { ok: true, data: { paidDate: paidDate ?? today, paymentNote } };
}

export function isValidEmail(value: string): boolean {
  return EMAIL_REGEX.test(value);
}
