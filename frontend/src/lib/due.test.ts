import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dueText, notices } from "./due";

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

test("says what needs attention, or nothing", () => {
  expect(notices({ soon: 0, overdue: 0 })).toEqual([]);
  expect(notices({ soon: 1, overdue: 1 })).toEqual([
    "1 investment has matured. Record what you received",
    "1 payment or maturity is less than 5 days away",
  ]);
  expect(notices({ soon: 2, overdue: 0 })).toEqual(["2 payments or maturities are less than 5 days away"]);
});
