import { describe, it, expect } from "vitest";
import {
  validateSendFormData,
  validateMarkPaidFormData,
  isValidEmail,
} from "@/lib/validators/status";
import { startOfTodayUTC, toDateInputValue } from "@/lib/money";

function formData(entries: [string, string][]): FormData {
  const fd = new FormData();
  for (const [k, v] of entries) fd.set(k, v);
  return fd;
}

describe("validateSendFormData", () => {
  it("accepts a valid submission with email on", () => {
    const result = validateSendFormData(formData([["sendEmail", "on"], ["message", "Hello"], ["markSentAnyway", ""]]));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual({ sendEmail: true, message: "Hello", markSentAnyway: false });
    }
  });

  it("accepts a valid submission with email off", () => {
    const result = validateSendFormData(formData([["message", ""]]));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.sendEmail).toBe(false);
      expect(result.data.message).toBe(null);
    }
  });

  it("parses markSentAnyway=true", () => {
    const result = validateSendFormData(formData([["markSentAnyway", "true"], ["sendEmail", "on"]]));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.markSentAnyway).toBe(true);
  });

  it("rejects a message over 500 chars", () => {
    const result = validateSendFormData(formData([["message", "A".repeat(501)]]));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.message).toBeDefined();
  });

  it("accepts a message of exactly 500 chars", () => {
    const result = validateSendFormData(formData([["message", "A".repeat(500)]]));
    expect(result.ok).toBe(true);
  });
});

describe("validateMarkPaidFormData", () => {
  const issueDate = new Date(Date.UTC(2026, 0, 10));

  it("accepts a valid payment date defaulting to today", () => {
    const today = toDateInputValue(startOfTodayUTC());
    const result = validateMarkPaidFormData(formData([["paidDate", today]]), issueDate);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.paymentNote).toBe(null);
  });

  it("rejects a future payment date", () => {
    const future = addDaysSafe(startOfTodayUTC(), 1);
    const result = validateMarkPaidFormData(formData([["paidDate", future]]), issueDate);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.paidDate).toContain("Payment date cannot be in the future");
  });

  it("rejects a payment date before the issue date", () => {
    const before = addDaysSafe(issueDate, -1);
    const result = validateMarkPaidFormData(formData([["paidDate", before]]), issueDate);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.paidDate).toContain("Payment date cannot be before the issue date");
  });

  it("rejects an impossible date", () => {
    const result = validateMarkPaidFormData(formData([["paidDate", "2026-02-30"]]), issueDate);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.paidDate).toContain("Invalid payment date");
  });

  it("accepts a payment date equal to the issue date", () => {
    const onIssue = toDateInputValue(issueDate);
    const result = validateMarkPaidFormData(formData([["paidDate", onIssue]]), issueDate);
    expect(result.ok).toBe(true);
  });

  it("rejects a payment note over 300 chars", () => {
    const today = toDateInputValue(startOfTodayUTC());
    const result = validateMarkPaidFormData(formData([["paidDate", today], ["paymentNote", "A".repeat(301)]]), issueDate);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors.paymentNote).toBeDefined();
  });
});

describe("isValidEmail", () => {
  it.each([
    ["client@example.com", true],
    ["a@b.co", true],
    ["", false],
    ["not-an-email", false],
    ["@example.com", false],
    ["client@", false],
  ])("returns %s for %s", (value, expected) => {
    expect(isValidEmail(value)).toBe(expected);
  });
});

function addDaysSafe(date: Date, days: number): string {
  const d = new Date(date.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
