import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { rateLimit, rateLimitKey, MAX_ATTEMPTS } from "@/lib/rate-limiter";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("rateLimit", () => {
  it("allows requests under the limit", () => {
    const result = rateLimit("rl:127.0.0.1:user@example.com");
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(MAX_ATTEMPTS - 1);
  });

  it("blocks after MAX_ATTEMPTS failed attempts", () => {
    const key = "rl:127.0.0.1:blocked@example.com";
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      const result = rateLimit(key);
      expect(result.allowed).toBe(true);
    }
    const blocked = rateLimit(key);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
  });

  it("resets after the window expires", () => {
    const key = "rl:127.0.0.1:reset@example.com";
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      rateLimit(key);
    }
    expect(rateLimit(key).allowed).toBe(false);

    vi.setSystemTime(new Date("2026-01-01T00:15:01Z")); // just past 15 min window
    const result = rateLimit(key);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(MAX_ATTEMPTS - 1);
  });

  it("tracks different identifiers independently", () => {
    rateLimit("rl:1.1.1.1:a@example.com");
    rateLimit("rl:1.1.1.1:a@example.com");
    expect(rateLimit("rl:1.1.1.1:b@example.com").allowed).toBe(true);
    expect(rateLimit("rl:2.2.2.2:a@example.com").allowed).toBe(true);
  });

  it("normalizes email in rateLimitKey", () => {
    expect(rateLimitKey("1.1.1.1", "User@Example.COM")).toBe("rl:1.1.1.1:user@example.com");
  });

  it("uses unknown for missing IP", () => {
    expect(rateLimitKey(null, "a@example.com")).toBe("rl:unknown:a@example.com");
  });
});
