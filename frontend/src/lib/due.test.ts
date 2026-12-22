import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dueText, soonSummary } from "./due";

beforeEach(() => vi.useFakeTimers({ now: new Date(2024, 1, 27, 9) }));
afterEach(() => vi.useRealTimers());

test("says how close a payment is, in words, when it is less than 5 days away", () => {
  expect(dueText("2024-02-27")).toBe("Due today");
  expect(dueText("2024-02-28")).toBe("Due tomorrow");
  expect(dueText("2024-02-29", "Matures")).toBe("Matures in 2 days");
  expect(dueText("2024-03-02")).toBe("Due in 4 days"); // across 29 February
});

test("stays quiet from 5 days on, and for past dates", () => {
  expect(dueText("2024-03-03")).toBeNull();
  expect(dueText("2024-02-26")).toBeNull();
});

test("counts what is due soon", () => {
  expect(soonSummary([null, "2024-03-10"])).toBeNull();
  expect(soonSummary(["2024-02-27", null])).toBe("1 payment or maturity is less than 5 days away");
  expect(soonSummary(["2024-02-27", "2024-03-01"])).toBe("2 payments or maturities are less than 5 days away");
});
