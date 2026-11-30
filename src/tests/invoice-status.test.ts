import { describe, it, expect } from "vitest";
import {
  TRANSITIONS,
  canTransition,
  type TransitionFrom,
  type TransitionTo,
} from "@/lib/invoice-status";

describe("TRANSITIONS", () => {
  it("defines the allowed transition table", () => {
    expect(Array.from(TRANSITIONS.DRAFT)).toEqual(["SENT"]);
    expect(Array.from(TRANSITIONS.SENT)).toEqual(["PAID"]);
    expect(Array.from(TRANSITIONS.PAID)).toEqual(["SENT"]);
  });
});

describe("canTransition", () => {
  const allowed: [TransitionFrom, TransitionTo][] = [
    ["DRAFT", "SENT"],
    ["SENT", "PAID"],
    ["PAID", "SENT"],
  ];
  const forbidden: [TransitionFrom, TransitionTo][] = [
    ["DRAFT", "DRAFT"],
    ["DRAFT", "PAID"],
    ["SENT", "DRAFT"],
    ["SENT", "SENT"],
    ["PAID", "DRAFT"],
    ["PAID", "PAID"],
  ];

  it("allows every allowed pair", () => {
    for (const [from, to] of allowed) {
      expect(canTransition(from, to)).toBe(true);
    }
  });

  it("forbids every forbidden pair", () => {
    for (const [from, to] of forbidden) {
      expect(canTransition(from, to)).toBe(false);
    }
  });

  it("is exhaustive over declared statuses", () => {
    const statuses = Object.keys(TRANSITIONS) as TransitionFrom[];
    expect(statuses.length).toBe(3);
    for (const from of statuses) {
      for (const to of statuses) {
        const expected = allowed.some(([f, t]) => f === from && t === to);
        expect(canTransition(from, to)).toBe(expected);
      }
    }
  });
});