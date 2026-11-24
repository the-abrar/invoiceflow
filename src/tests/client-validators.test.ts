import { describe, it, expect } from "vitest";
import { clientSchema, type ClientInput } from "@/lib/validators/client";

function parse(data: Partial<ClientInput>) {
  return clientSchema.safeParse(data);
}

describe("clientSchema", () => {
  it("accepts a valid client", () => {
    const result = parse({
      name: "Acme Ltd",
      email: "Acme@Example.COM",
      phone: "+44 20 7946 0958",
      vatNumber: "GB 123456789",
      address: "1 High Street, London",
      notes: "A note",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.email).toBe("acme@example.com");
      expect(result.data.vatNumber).toBe("GB 123456789");
      expect(result.data.phone).toBe("+44 20 7946 0958");
    }
  });

  it("lowercases the email", () => {
    const result = parse({ name: "A", email: "FOO@Bar.COM" });
    expect(result.success).toBe(false); // name too short
    const ok = parse({ name: "Ab", email: "FOO@Bar.COM" });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.email).toBe("foo@bar.com");
    }
  });

  it("rejects name shorter than 2 chars", () => {
    const result = parse({ name: "A", email: "a@b.com" });
    expect(result.success).toBe(false);
  });

  it("rejects name longer than 100 chars", () => {
    const result = parse({ name: "A".repeat(101), email: "a@b.com" });
    expect(result.success).toBe(false);
  });

  it("rejects a bad email", () => {
    const result = parse({ name: "Ab", email: "not-an-email" });
    expect(result.success).toBe(false);
  });

  it("rejects email longer than 254 chars", () => {
    const result = parse({ name: "Ab", email: `${"a".repeat(249)}@b.com` });
    expect(result.success).toBe(false);
  });

  it("accepts a valid phone", () => {
    const ok = parse({ name: "Ab", email: "a@b.com", phone: "+44 (20) 7946-0958" });
    expect(ok.success).toBe(true);
  });

  it("rejects a phone with invalid characters", () => {
    const result = parse({ name: "Ab", email: "a@b.com", phone: "abc123" });
    expect(result.success).toBe(false);
  });

  it("rejects a phone longer than 30 chars", () => {
    const result = parse({ name: "Ab", email: "a@b.com", phone: "+".repeat(31) });
    expect(result.success).toBe(false);
  });

  it("uppercases the VAT number", () => {
    const ok = parse({ name: "Ab", email: "a@b.com", vatNumber: "gb abcd 123" });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.vatNumber).toBe("GB ABCD 123");
    }
  });

  it("rejects a VAT number with invalid characters", () => {
    const result = parse({ name: "Ab", email: "a@b.com", vatNumber: "GB-123" });
    expect(result.success).toBe(false);
  });

  it("rejects a VAT number longer than 30 chars", () => {
    const result = parse({ name: "Ab", email: "a@b.com", vatNumber: "A".repeat(31) });
    expect(result.success).toBe(false);
  });

  it("rejects an address longer than 300 chars", () => {
    const result = parse({ name: "Ab", email: "a@b.com", address: "A".repeat(301) });
    expect(result.success).toBe(false);
  });

  it("rejects notes longer than 1000 chars", () => {
    const result = parse({ name: "Ab", email: "a@b.com", notes: "A".repeat(1001) });
    expect(result.success).toBe(false);
  });

  it("empty optionals become undefined", () => {
    const ok = parse({
      name: "Ab",
      email: "a@b.com",
      phone: "",
      vatNumber: "",
      address: "",
      notes: "",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.phone).toBeUndefined();
      expect(ok.data.vatNumber).toBeUndefined();
      expect(ok.data.address).toBeUndefined();
      expect(ok.data.notes).toBeUndefined();
    }
  });

  it("missing optionals become undefined", () => {
    const ok = parse({ name: "Ab", email: "a@b.com" });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.phone).toBeUndefined();
      expect(ok.data.vatNumber).toBeUndefined();
      expect(ok.data.address).toBeUndefined();
      expect(ok.data.notes).toBeUndefined();
    }
  });
});
