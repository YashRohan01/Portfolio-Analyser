import { compactRupees, duration, percent, percentExact, rupees, signedRupees, tone, units, weekday } from "./format";

test("groups rupees the Indian way", () => {
  expect(rupees("1234567.89")).toBe("₹12,34,568");
  expect(rupees(null)).toBe("–");
});

test("shows the sign of a gain or loss", () => {
  expect(signedRupees("500")).toBe("+₹500");
  expect(signedRupees("-500")).toBe("−₹500");
  expect(signedRupees(0)).toBe("₹0");
  expect([tone("1"), tone("-1"), tone("0"), tone(null)]).toEqual(["up", "down", "", ""]);
});

test("turns ratios into percentages", () => {
  expect(percent("0.1234")).toBe("+12.3%");
  expect(percent("-0.05")).toBe("−5.0%");
  expect(percentExact("0.0002")).toBe("+0.02%");
});

test("shortens axis labels to K, L and Cr", () => {
  expect([950, 45_000, 120_000, 34_000_000, -45_000].map(compactRupees)).toEqual(["₹950", "₹45K", "₹1.2L", "₹3.4Cr", "−₹45K"]);
});

test("keeps three decimals of a unit", () => {
  expect(units("12.345678")).toBe("12.346");
});

test("reads dates without shifting them across time zones", () => {
  expect(weekday("2026-12-22")).toBe("Tue");
});

test("describes how long something was held", () => {
  expect([1, 20, 100, 366, 1900].map(duration)).toEqual(["1 day", "20 days", "3 months", "1 year", "5 years 2 mo"]);
});
