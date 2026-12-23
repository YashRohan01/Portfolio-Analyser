import { expect, test } from "vitest";
import { foldSlices } from "../components/Donut";
import { monthsBefore, periodDates } from "./range";
import { firstPurchase, MONTHLY, monthlyChoices, recurrenceText, repeatOnFor } from "./recurrence";

test("months are counted back to a day that exists", () => {
  expect(monthsBefore("2025-03-31", 1)).toBe("2025-02-28");
  expect(monthsBefore("2025-01-15", 3)).toBe("2024-10-15");
  expect(monthsBefore("2024-02-29", 12)).toBe("2023-02-28");
  expect(monthsBefore("2025-12-01", 12)).toBe("2024-12-01");
});

test("the monthly choices follow the first purchase", () => {
  const labels = (date: string) => monthlyChoices(date).map((choice) => choice.label);
  expect(labels("")).toEqual(["on the same day each month"]);
  expect(labels("2025-01-03")).toEqual(["on the same day each month", "on every first Friday"]);
  expect(labels("2025-01-31")).toEqual(["on the same day each month", "on every last Friday"]);
  const last = { ...MONTHLY, repeatOn: "LAST_WEEKDAY" as const };
  expect(recurrenceText(last, "2025-01-31")).toBe("Every month on the last Friday, forever");
  expect(repeatOnFor(last, "2025-01-03")).toBe("SAME_DAY"); // no longer the last one
});

test("parts beyond the sixth are added up, unless there is only one more", () => {
  const slices = Array.from({ length: 8 }, (_, index) => ({ name: `Part ${index}`, value: "10", share: "0.1" }));
  const shown = foldSlices(slices);
  expect(foldSlices(slices.slice(0, 7)).at(-1)).toMatchObject({ name: "Part 6" });
  expect(shown).toHaveLength(7);
  expect(shown[6]).toMatchObject({ name: "Everything else", value: "20", share: "0.2" });
});

test("a period ends today and counts today as one of its days", () => {
  expect(periodDates("7D", "2026-03-04")).toEqual({ since: "2026-02-26", until: "2026-03-04" });
  expect(periodDates("30D", "2026-12-22").since).toBe("2026-11-23");
  expect(periodDates("60D", "2026-12-22").since).toBe("2026-10-24");
  expect(periodDates("1M", "2026-12-22").since).toBe("2026-11-22");
  expect(periodDates("2M", "2026-12-31").since).toBe("2026-10-31");
  expect(periodDates("6M", "2026-08-31").since).toBe("2026-02-28");
  expect(periodDates("1Y", "2026-12-22").since).toBe("2025-12-22");
  expect(periodDates("MONTH", "2026-12-22").since).toBe("2026-12-01");
  expect(periodDates("YEAR", "2026-12-22").since).toBe("2026-01-01");
});

test("a weekly plan starts on the first chosen weekday from the picked date on", () => {
  const mondays = { ...MONTHLY, unit: "WEEK" as const, weekday: 1 };
  expect(firstPurchase(mondays, "2026-12-01")).toBe("2026-12-07");
  expect(firstPurchase(mondays, "2026-12-07")).toBe("2026-12-07");
  expect(firstPurchase(mondays, "2026-12-29")).toBe("2027-01-04");
  expect(firstPurchase({ ...mondays, unit: "MONTH" }, "2026-12-01")).toBe("2026-12-01"); // only for weeks
  expect(recurrenceText(mondays, "")).toBe("Every week on Monday, forever");
  expect(recurrenceText({ ...mondays, weekday: null }, "2026-12-02")).toBe("Every week on Wednesday, forever");
});
