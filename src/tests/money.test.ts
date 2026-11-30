import { describe, it, expect } from "vitest";
import {
  CURRENCIES,
  isCurrency,
  MAX_ITEMS,
  MAX_QUANTITY,
  MAX_UNIT_AMOUNT,
  MAX_VAT_BPS,
  lineTotal,
  calcTotals,
  parseMoneyToMinor,
  parsePercentToBps,
  formatMoney,
  minorToInputString,
  formatBps,
  parseDateOnly,
  toDateInputValue,
  addDays,
  startOfTodayUTC,
  displayStatus,
  formatInvoiceNumber,
} from "@/lib/money";

describe("currency", () => {
  it("defines GBP, USD, EUR", () => {
    expect(CURRENCIES).toEqual(["GBP", "USD", "EUR"]);
  });

  it("isCurrency narrows the type", () => {
    expect(isCurrency("GBP")).toBe(true);
    expect(isCurrency("usd")).toBe(false);
    expect(isCurrency("JPY")).toBe(false);
    expect(isCurrency("")).toBe(false);
  });
});

describe("limits", () => {
  it("limits are integers below MAX_SAFE_INTEGER with safe worst case", () => {
    expect(Number.isInteger(MAX_ITEMS)).toBe(true);
    expect(Number.isInteger(MAX_QUANTITY)).toBe(true);
    expect(Number.isInteger(MAX_UNIT_AMOUNT)).toBe(true);
    expect(Number.isInteger(MAX_VAT_BPS)).toBe(true);
    const worstCase = MAX_QUANTITY * MAX_UNIT_AMOUNT;
    expect(worstCase).toBeLessThan(Number.MAX_SAFE_INTEGER);
    // Even summing MAX_ITEMS worst-case lines stays safe.
    expect(worstCase * MAX_ITEMS).toBeLessThan(Number.MAX_SAFE_INTEGER);
  });
});

describe("lineTotal", () => {
  it("multiplies quantity by unit amount in minor units", () => {
    expect(lineTotal(2, 5000)).toBe(10000);
    expect(lineTotal(1, 3333)).toBe(3333);
    expect(lineTotal(0, 100)).toBe(0);
    expect(Number.isInteger(lineTotal(3, 7))).toBe(true);
  });
});

describe("calcTotals", () => {
  it("VAT once on subtotal, half-up rounding, all integers", () => {
    // subtotal 1005 at 2000 bps -> 201
    expect(calcTotals([{ quantity: 1, unitAmount: 1005 }], 2000)).toEqual({ subtotal: 1005, vat: 201, total: 1206 });
    // subtotal 1 at 2000 bps -> 0
    expect(calcTotals([{ quantity: 1, unitAmount: 1 }], 2000)).toEqual({ subtotal: 1, vat: 0, total: 1 });
    // subtotal 2500 at 500 bps -> 125
    expect(calcTotals([{ quantity: 1, unitAmount: 2500 }], 500)).toEqual({ subtotal: 2500, vat: 125, total: 2625 });
    // subtotal 999 at 2000 bps -> 200 (199.8 rounds to 200)
    expect(calcTotals([{ quantity: 1, unitAmount: 999 }], 2000)).toEqual({ subtotal: 999, vat: 200, total: 1199 });
  });

  it("zero VAT", () => {
    expect(calcTotals([{ quantity: 3, unitAmount: 100 }], 0)).toEqual({ subtotal: 300, vat: 0, total: 300 });
  });

  it("empty items is zero", () => {
    expect(calcTotals([], 2000)).toEqual({ subtotal: 0, vat: 0, total: 0 });
  });

  it("sums multiple lines", () => {
    expect(calcTotals([{ quantity: 2, unitAmount: 5000 }, { quantity: 1, unitAmount: 3333 }], 2000)).toEqual({
      subtotal: 13333,
      vat: 2667,
      total: 16000,
    });
  });

  it("every output is an integer", () => {
    const result = calcTotals([{ quantity: 7, unitAmount: 1234 }, { quantity: 9, unitAmount: 5678 }], 1234);
    expect(Number.isInteger(result.subtotal)).toBe(true);
    expect(Number.isInteger(result.vat)).toBe(true);
    expect(Number.isInteger(result.total)).toBe(true);
  });
});

describe("parseMoneyToMinor", () => {
  it.each([
    ["12", 1200],
    ["12.5", 1250],
    ["12.50", 1250],
    ["1,234.56", 123456],
    ["0", 0],
    ["999999.99", MAX_UNIT_AMOUNT],
  ])("accepts %s -> %i minor units", (input, expected) => {
    const result = parseMoneyToMinor(input);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.minor).toBe(expected);
  });

  it.each(["", "-5", "12.345", "abc", "1e2", "1,23.45", "12,34", ".5", "12."])("rejects %s", (input) => {
    const result = parseMoneyToMinor(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(typeof result.error).toBe("string");
  });

  it("rejects values above the max", () => {
    const result = parseMoneyToMinor("1000000.00");
    expect(result.ok).toBe(false);
  });
});

describe("parsePercentToBps", () => {
  it.each([
    ["20", 2000],
    ["20.0", 2000],
    ["5.5", 550],
    ["0", 0],
    ["100", MAX_VAT_BPS],
    ["0.05", 5],
    ["99.99", 9999],
  ])("accepts %s -> %i bps", (input, expected) => {
    const result = parsePercentToBps(input);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.bps).toBe(expected);
  });

  it.each(["", "-1", "100.01", "abc", "5.555", "1e2"])("rejects %s", (input) => {
    const result = parsePercentToBps(input);
    expect(result.ok).toBe(false);
  });
});

describe("formatMoney", () => {
  it("formats GBP/USD/EUR with symbols", () => {
    expect(formatMoney(1250, "GBP")).toBe("£12.50");
    expect(formatMoney(1250, "USD")).toBe("US$12.50");
    expect(formatMoney(1250, "EUR")).toContain("12.50");
  });

  it("formats zero and large amounts", () => {
    expect(formatMoney(0, "GBP")).toBe("£0.00");
    expect(formatMoney(MAX_UNIT_AMOUNT, "GBP")).toBe("£999,999.99");
  });
});

describe("minorToInputString", () => {
  it("converts minor units to 2-decimal string", () => {
    expect(minorToInputString(1050)).toBe("10.50");
    expect(minorToInputString(0)).toBe("0.00");
    expect(minorToInputString(1234)).toBe("12.34");
    expect(minorToInputString(100)).toBe("1.00");
  });
});

describe("formatBps", () => {
  it.each([
    [2000, "20%"],
    [0, "0%"],
    [550, "5.5%"],
    [505, "5.05%"],
    [500, "5%"],
    [10000, "100%"],
  ])("formats %i bps -> %s", (bps, expected) => {
    expect(formatBps(bps)).toBe(expected);
  });
});

describe("parseDateOnly", () => {
  it("parses valid dates at UTC midnight", () => {
    const d = parseDateOnly("2026-01-15");
    expect(d).not.toBeNull();
    if (d) {
      expect(d.getUTCFullYear()).toBe(2026);
      expect(d.getUTCMonth()).toBe(0);
      expect(d.getUTCDate()).toBe(15);
      expect(d.getUTCHours()).toBe(0);
    }
  });

  it.each(["2026-02-30", "2026-13-01", "2026-01-00", "not-a-date", "2026-1-5", ""])("rejects %s", (input) => {
    expect(parseDateOnly(input)).toBeNull();
  });
});

describe("toDateInputValue / addDays / startOfTodayUTC", () => {
  it("round-trips a date", () => {
    const d = parseDateOnly("2026-03-05")!;
    expect(toDateInputValue(d)).toBe("2026-03-05");
  });

  it("adds days across month boundary", () => {
    const d = parseDateOnly("2026-01-28")!;
    expect(toDateInputValue(addDays(d, 3))).toBe("2026-01-31");
    expect(toDateInputValue(addDays(d, 4))).toBe("2026-02-01");
  });

  it("startOfTodayUTC is midnight", () => {
    const now = new Date(Date.UTC(2026, 5, 15, 14, 30, 45));
    const start = startOfTodayUTC(now);
    expect(start.getUTCHours()).toBe(0);
    expect(start.getUTCMinutes()).toBe(0);
    expect(toDateInputValue(start)).toBe("2026-06-15");
  });
});

describe("displayStatus", () => {
  it("returns stored status when not overdue", () => {
    const dueFuture = new Date(Date.UTC(2026, 11, 31));
    expect(displayStatus({ status: "SENT", dueDate: dueFuture }, new Date(Date.UTC(2026, 11, 1)))).toBe("SENT");
    expect(displayStatus({ status: "DRAFT", dueDate: dueFuture })).toBe("DRAFT");
    expect(displayStatus({ status: "PAID", dueDate: dueFuture })).toBe("PAID");
  });

  it("returns OVERDUE when SENT and due date is in the past", () => {
    const duePast = new Date(Date.UTC(2026, 0, 10));
    const today = new Date(Date.UTC(2026, 0, 15));
    expect(displayStatus({ status: "SENT", dueDate: duePast }, today)).toBe("OVERDUE");
  });

  it("is not overdue when due date is today", () => {
    const dueToday = new Date(Date.UTC(2026, 0, 15));
    expect(displayStatus({ status: "SENT", dueDate: dueToday }, new Date(Date.UTC(2026, 0, 15)))).toBe("SENT");
  });

  it("never marks non-SENT invoices OVERDUE", () => {
    const duePast = new Date(Date.UTC(2026, 0, 10));
    expect(displayStatus({ status: "DRAFT", dueDate: duePast })).toBe("DRAFT");
  });
});

describe("formatInvoiceNumber", () => {
  it("pads to 4 digits and grows beyond", () => {
    expect(formatInvoiceNumber(1)).toBe("INV-0001");
    expect(formatInvoiceNumber(7)).toBe("INV-0007");
    expect(formatInvoiceNumber(12)).toBe("INV-0012");
    expect(formatInvoiceNumber(1234)).toBe("INV-1234");
    expect(formatInvoiceNumber(12345)).toBe("INV-12345");
  });
});
