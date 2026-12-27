import { expect, test } from "vitest";
import { dutyIn, investedOf, paidFor } from "./stampDuty";

test("stamp duty is taken out of what is paid, since July 2020", () => {
  expect(investedOf(3000, "2024-01-10")).toBe(2999.85);
  expect(dutyIn(3000, "2020-07-01")).toBe(0.15);
  expect(investedOf(3000, "2020-06-30")).toBe(3000);
  expect(investedOf(100, "2024-01-10")).toBe(100); // less than half a paisa
});

test("a fixed number of units costs the duty as well", () => {
  expect(paidFor(3000, "2024-01-10")).toBe(3000.15);
  expect(paidFor(3000, "2019-01-10")).toBe(3000);
});
