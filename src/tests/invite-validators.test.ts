import { describe, it, expect } from "vitest";
import { inviteSchema, type InviteInput } from "@/lib/validators";

describe("inviteSchema", () => {
  it("accepts a valid email with default role MEMBER", () => {
    const parsed = inviteSchema.safeParse({ email: "jane@example.com" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe("jane@example.com");
      expect(parsed.data.role).toBe("MEMBER");
    }
  });

  it("accepts a valid email with explicit MEMBER role", () => {
    const parsed = inviteSchema.safeParse({ email: "jane@example.com", role: "MEMBER" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.role).toBe("MEMBER");
    }
  });

  it("accepts a valid email with OWNER role", () => {
    const parsed = inviteSchema.safeParse({ email: "jane@example.com", role: "OWNER" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.role).toBe("OWNER");
    }
  });

  it("lowercases uppercase email", () => {
    const parsed = inviteSchema.safeParse({ email: "Jane@Example.COM" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe("jane@example.com");
    }
  });

  it("trims whitespace from email", () => {
    const parsed = inviteSchema.safeParse({ email: "  jane@example.com  " });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.email).toBe("jane@example.com");
    }
  });

  it("rejects a bad email", () => {
    const parsed = inviteSchema.safeParse({ email: "not-an-email" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues.some((i) => i.path[0] === "email")).toBe(true);
    }
  });

  it("rejects an email over 254 characters", () => {
    const longEmail = "a".repeat(250) + "@b.com";
    const parsed = inviteSchema.safeParse({ email: longEmail });
    expect(parsed.success).toBe(false);
  });

  it("rejects a bad role", () => {
    const parsed = inviteSchema.safeParse({ email: "jane@example.com", role: "ADMIN" as unknown as "MEMBER" | "OWNER" });
    expect(parsed.success).toBe(false);
  });

  it("infers the correct type", () => {
    type Input = InviteInput;
    const check: Input = { email: "a@b.com", role: "MEMBER" };
    expect(check.role).toBe("MEMBER");
  });
});
