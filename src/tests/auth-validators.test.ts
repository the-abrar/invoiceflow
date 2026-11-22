import { describe, it, expect } from "vitest";
import { registerSchema, loginSchema } from "@/lib/validators/auth";

describe("registerSchema", () => {
  it("accepts valid input", () => {
    const result = registerSchema.safeParse({
      name: "Jane Doe",
      email: "Jane@Example.COM",
      password: "Abc12345",
      confirmPassword: "Abc12345",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("jane@example.com");
      expect(result.data.name).toBe("Jane Doe");
    }
  });

  it("rejects short password (< 8 chars)", () => {
    const result = registerSchema.safeParse({
      name: "Jane",
      email: "jane@example.com",
      password: "Abc1234",
      confirmPassword: "Abc1234",
    });
    expect(result.success).toBe(false);
  });

  it("rejects password without a number", () => {
    const result = registerSchema.safeParse({
      name: "Jane",
      email: "jane@example.com",
      password: "Abcdefgh",
      confirmPassword: "Abcdefgh",
    });
    expect(result.success).toBe(false);
  });

  it("rejects password without a letter", () => {
    const result = registerSchema.safeParse({
      name: "Jane",
      email: "jane@example.com",
      password: "12345678",
      confirmPassword: "12345678",
    });
    expect(result.success).toBe(false);
  });

  it("rejects mismatched confirmPassword", () => {
    const result = registerSchema.safeParse({
      name: "Jane",
      email: "jane@example.com",
      password: "Abc12345",
      confirmPassword: "Abc12346",
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.some((i) => i.path.includes("confirmPassword"))).toBe(true);
    }
  });

  it("rejects invalid email", () => {
    const result = registerSchema.safeParse({
      name: "Jane",
      email: "not-an-email",
      password: "Abc12345",
      confirmPassword: "Abc12345",
    });
    expect(result.success).toBe(false);
  });

  it("lowercases email", () => {
    const result = registerSchema.safeParse({
      name: "Jane",
      email: "JANE@Example.COM",
      password: "Abc12345",
      confirmPassword: "Abc12345",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("jane@example.com");
    }
  });

  it("rejects password longer than 72 chars", () => {
    const longPassword = "A" + "b1".repeat(36) + "c"; // 73 chars
    const result = registerSchema.safeParse({
      name: "Jane",
      email: "jane@example.com",
      password: longPassword,
      confirmPassword: longPassword,
    });
    expect(result.success).toBe(false);
  });

  it("rejects name shorter than 2 chars", () => {
    const result = registerSchema.safeParse({
      name: "J",
      email: "jane@example.com",
      password: "Abc12345",
      confirmPassword: "Abc12345",
    });
    expect(result.success).toBe(false);
  });
});

describe("loginSchema", () => {
  it("accepts valid input", () => {
    const result = loginSchema.safeParse({
      email: "Jane@Example.COM",
      password: "password123",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("jane@example.com");
    }
  });

  it("rejects invalid email", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "password123",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty password", () => {
    const result = loginSchema.safeParse({
      email: "jane@example.com",
      password: "",
    });
    expect(result.success).toBe(false);
  });

  it("lowercases email", () => {
    const result = loginSchema.safeParse({
      email: "JANE@Example.COM",
      password: "password123",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("jane@example.com");
    }
  });
});
