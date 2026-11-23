import { describe, it, expect } from "vitest";
import { slugify, isReserved, isValidSlugFormat } from "@/lib/slug";

describe("slugify", () => {
  it("converts a simple name to lowercase slug", () => {
    expect(slugify("Acme Ltd")).toBe("acme-ltd");
  });

  it("uppercases are lowercased", () => {
    expect(slugify("ACME LTD")).toBe("acme-ltd");
  });

  it("strips symbols and collapses dashes", () => {
    expect(slugify("Acme @!# Ltd")).toBe("acme-ltd");
  });

  it("strips diacritics", () => {
    expect(slugify("Café Múnich")).toBe("cafe-munich");
  });

  it("trims leading/trailing dashes", () => {
    expect(slugify("  Acme Ltd  ")).toBe("acme-ltd");
  });

  it("truncates to 40 characters", () => {
    const longName = "A Very Long Organization Name That Exceeds Forty Characters Limit";
    const result = slugify(longName);
    expect(result.length).toBeLessThanOrEqual(40);
    expect(isValidSlugFormat(result)).toBe(true);
  });

  it("falls back to 'org' for symbols-only names", () => {
    expect(slugify("!!!@@@###")).toBe("org");
  });

  it("falls back to 'org' for empty string", () => {
    expect(slugify("")).toBe("org");
  });

  it("falls back to 'org' for non-Latin letters only", () => {
    expect(slugify("서비스")).toBe("org");
  });

  it("handles multiple spaces", () => {
    expect(slugify("Acme    Ltd")).toBe("acme-ltd");
  });
});

describe("isReserved", () => {
  it("returns true for reserved slugs", () => {
    expect(isReserved("new")).toBe(true);
    expect(isReserved("api")).toBe(true);
    expect(isReserved("dashboard")).toBe(true);
    expect(isReserved("settings")).toBe(true);
  });

  it("returns false for non-reserved slugs", () => {
    expect(isReserved("acme-ltd")).toBe(false);
    expect(isReserved("my-org")).toBe(false);
  });
});

describe("isValidSlugFormat", () => {
  it("accepts valid slugs", () => {
    expect(isValidSlugFormat("acme-ltd")).toBe(true);
    expect(isValidSlugFormat("org")).toBe(true);
    expect(isValidSlugFormat("a1b2-c3d4")).toBe(true);
  });

  it("rejects invalid slugs", () => {
    expect(isValidSlugFormat("")).toBe(false);
    expect(isValidSlugFormat("ABC")).toBe(false);
    expect(isValidSlugFormat("acme_ltd")).toBe(false);
    expect(isValidSlugFormat("-acme")).toBe(false);
    expect(isValidSlugFormat("acme-")).toBe(false);
  });
});
