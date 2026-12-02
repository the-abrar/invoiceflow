import { describe, it, expect } from "vitest";
import {
  FREE_MONTHLY_INVOICE_LIMIT,
  PRO_PRICE_LABEL,
  periodKey,
  getLimit,
  evaluateUsage,
  nextPeriodStart,
} from "@/lib/plan-limits";

describe("periodKey", () => {
  it("returns UTC YYYY-MM", () => {
    expect(periodKey(new Date(Date.UTC(2026, 11, 31, 23, 59, 59)))).toBe("2026-12");
    expect(periodKey(new Date(Date.UTC(2027, 0, 1, 0, 0, 0)))).toBe("2027-01");
    expect(periodKey(new Date(Date.UTC(2026, 0, 15)))).toBe("2026-01");
  });

  it("uses UTC not local time", () => {
    // 2026-12-31 23:59:59 UTC is still 2026-12 even in a UTC+13 local zone.
    expect(periodKey(new Date(Date.UTC(2026, 11, 31, 23, 59, 59)))).toBe("2026-12");
  });
});

describe("getLimit", () => {
  it("FREE limit is 5", () => {
    expect(getLimit("FREE")).toBe(FREE_MONTHLY_INVOICE_LIMIT);
  });

  it("PRO is unlimited (null)", () => {
    expect(getLimit("PRO")).toBeNull();
  });
});

describe("evaluateUsage", () => {
  it("FREE under the limit is allowed", () => {
    expect(evaluateUsage({ plan: "FREE", used: 3 })).toEqual({
      allowed: true,
      used: 3,
      limit: 5,
      remaining: 2,
    });
  });

  it("FREE at the limit is not allowed", () => {
    expect(evaluateUsage({ plan: "FREE", used: 5 })).toEqual({
      allowed: false,
      used: 5,
      limit: 5,
      remaining: 0,
    });
  });

  it("FREE over the limit is not allowed", () => {
    expect(evaluateUsage({ plan: "FREE", used: 6 })).toEqual({
      allowed: false,
      used: 6,
      limit: 5,
      remaining: 0,
    });
  });

  it("PRO is always allowed with null limit/remaining", () => {
    for (const used of [0, 5, 100]) {
      expect(evaluateUsage({ plan: "PRO", used })).toEqual({
        allowed: true,
        used,
        limit: null,
        remaining: null,
      });
    }
  });
});

describe("nextPeriodStart", () => {
  it("rolls to the first day of the next month", () => {
    expect(nextPeriodStart(new Date(Date.UTC(2026, 11, 15))).toISOString()).toBe(
      new Date(Date.UTC(2027, 0, 1)).toISOString(),
    );
  });

  it("year rollover: Dec 31 23:59:59 UTC -> Jan 1 00:00:00 next year", () => {
    expect(nextPeriodStart(new Date(Date.UTC(2026, 11, 31, 23, 59, 59))).toISOString()).toBe(
      new Date(Date.UTC(2027, 0, 1)).toISOString(),
    );
  });

  it("January rolls to February", () => {
    expect(nextPeriodStart(new Date(Date.UTC(2026, 0, 31))).toISOString()).toBe(
      new Date(Date.UTC(2026, 1, 1)).toISOString(),
    );
  });
});

describe("constants", () => {
  it("exports the free limit and pro price label", () => {
    expect(FREE_MONTHLY_INVOICE_LIMIT).toBe(5);
    expect(PRO_PRICE_LABEL).toBe("GBP 9 / month");
  });
});
