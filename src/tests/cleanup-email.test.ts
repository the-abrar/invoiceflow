import { describe, it, expect } from "vitest";
import { isTestEmail, TEST_EMAIL_REGEX } from "@/lib/test-email";

describe("isTestEmail (dev-cleanup-test-data matcher)", () => {
  it("matches test1@example.com through testN@example.com", () => {
    for (const n of [0, 1, 2, 9, 10, 999]) {
      expect(isTestEmail(`test${n}@example.com`)).toBe(true);
    }
  });

  it("matches allowed separators digits, dots, underscores, hyphens", () => {
    expect(isTestEmail("test@example.com")).toBe(true);
    expect(isTestEmail("test.user@example.com")).toBe(true);
    expect(isTestEmail("test_user@example.com")).toBe(true);
    expect(isTestEmail("test-user@example.com")).toBe(true);
    expect(isTestEmail("test12.user_3-name@example.com")).toBe(true);
  });

  it("is case-insensitive", () => {
    expect(isTestEmail("TEST1@EXAMPLE.COM")).toBe(true);
    expect(isTestEmail("Test1@Example.Com")).toBe(true);
  });

  it("rejects non-test emails and non-example.com domains", () => {
    expect(isTestEmail("test@example.com.org")).toBe(false);
    expect(isTestEmail("test@other.com")).toBe(false);
    expect(isTestEmail("user@example.com")).toBe(false);
    expect(isTestEmail("admin@example.com")).toBe(false);
    expect(isTestEmail("")).toBe(false);
    expect(isTestEmail("notanemail")).toBe(false);
  });

  it("rejects test emails with disallowed characters", () => {
    expect(isTestEmail("test+1@example.com")).toBe(false);
    expect(isTestEmail("test 1@example.com")).toBe(false);
  });

  it("TEST_EMAIL_REGEX anchors the full string", () => {
    expect(TEST_EMAIL_REGEX.test("xtest1@example.com")).toBe(false);
    expect(TEST_EMAIL_REGEX.test("test1@example.com.extra")).toBe(false);
  });
});
