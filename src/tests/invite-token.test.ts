import { describe, it, expect } from "vitest";
import {
  generateInviteToken,
  hashInviteToken,
  INVITE_TTL_MS,
  isInviteExpired,
  maskEmail,
} from "@/lib/invite-token";

describe("generateInviteToken", () => {
  it("returns a raw token and a hash", () => {
    const { raw, hash } = generateInviteToken();
    expect(typeof raw).toBe("string");
    expect(typeof hash).toBe("string");
    expect(raw.length).toBeGreaterThan(0);
    expect(hash.length).toBe(64); // SHA-256 hex = 64 chars
  });

  it("raw token is base64url charset", () => {
    const { raw } = generateInviteToken();
    expect(/^[A-Za-z0-9_-]+$/.test(raw)).toBe(true);
  });

  it("two tokens are different", () => {
    const a = generateInviteToken();
    const b = generateInviteToken();
    expect(a.raw).not.toBe(b.raw);
    expect(a.hash).not.toBe(b.hash);
  });

  it("raw is never equal to hash", () => {
    const { raw, hash } = generateInviteToken();
    expect(raw).not.toBe(hash);
  });
});

describe("hashInviteToken", () => {
  it("is deterministic", () => {
    const raw = "test-token-123";
    expect(hashInviteToken(raw)).toBe(hashInviteToken(raw));
  });

  it("produces a SHA-256 hex digest", () => {
    const hash = hashInviteToken("abc");
    expect(hash).toHaveLength(64);
    expect(/^[0-9a-f]+$/.test(hash)).toBe(true);
  });
});

describe("INVITE_TTL_MS", () => {
  it("is 7 days", () => {
    expect(INVITE_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

describe("isInviteExpired", () => {
  const now = new Date("2026-01-01T12:00:00Z");

  it("returns false when expiresAt is in the future", () => {
    const future = new Date(now.getTime() + 1000);
    expect(isInviteExpired(future, now)).toBe(false);
  });

  it("returns true when expiresAt is exactly now (boundary)", () => {
    expect(isInviteExpired(now, now)).toBe(true);
  });

  it("returns true when expiresAt is in the past", () => {
    const past = new Date(now.getTime() - 1000);
    expect(isInviteExpired(past, now)).toBe(true);
  });

  it("defaults to current time when no now is provided", () => {
    const past = new Date(Date.now() - 1000);
    expect(isInviteExpired(past)).toBe(true);
  });
});

describe("maskEmail", () => {
  it("masks a normal email", () => {
    expect(maskEmail("jane@gmail.com")).toBe("j***@gmail.com");
  });

  it("masks a short local part", () => {
    expect(maskEmail("a@gmail.com")).toBe("***@gmail.com");
  });

  it("masks a two-char local part", () => {
    expect(maskEmail("ab@gmail.com")).toBe("***@gmail.com");
  });

  it("handles missing @ gracefully", () => {
    expect(maskEmail("notanemail")).toBe("***@***");
  });
});
