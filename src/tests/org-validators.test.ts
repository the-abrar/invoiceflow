import { describe, it, expect } from "vitest";
import { createOrgSchema } from "@/lib/validators/org";

describe("createOrgSchema", () => {
  it("accepts valid name", () => {
    const result = createOrgSchema.safeParse({ name: "Acme Ltd" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Acme Ltd");
    }
  });

  it("trims whitespace", () => {
    const result = createOrgSchema.safeParse({ name: "  Acme Ltd  " });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.name).toBe("Acme Ltd");
    }
  });

  it("rejects name shorter than 2 chars", () => {
    const result = createOrgSchema.safeParse({ name: "A" });
    expect(result.success).toBe(false);
  });

  it("rejects name longer than 60 chars", () => {
    const longName = "A".repeat(61);
    const result = createOrgSchema.safeParse({ name: longName });
    expect(result.success).toBe(false);
  });

  it("accepts name exactly 60 chars", () => {
    const name60 = "A".repeat(60);
    const result = createOrgSchema.safeParse({ name: name60 });
    expect(result.success).toBe(true);
  });
});
