import { expect, test } from "vitest";
import { foldSlices } from "../components/Donut";
import { monthsBefore } from "./range";
import { MONTHLY, monthlyChoices, recurrenceText, repeatOnFor } from "./recurrence";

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

test("parts beyond the fifth are added up", () => {
  const slices = Array.from({ length: 7 }, (_, index) => ({ name: `Part ${index}`, value: "10", share: "0.1" }));
  const shown = foldSlices(slices);
  expect(shown).toHaveLength(6);
  expect(shown[5]).toMatchObject({ name: "Everything else", value: "20", share: "0.2" });
});
