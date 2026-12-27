import { expect, test } from "vitest";
import { grouped, groupedInside, settled, ungrouped } from "./numberText";

test.each([
  ["", ""],
  ["999", "999"],
  ["1000", "1,000"],
  ["35000", "35,000"],
  ["350000", "3,50,000"],
  ["123456789", "12,34,56,789"],
  ["-350000.5", "-3,50,000.5"],
  ["1000.123456", "1,000.123456"],
  ["5000.", "5,000."],
  [".5", ".5"],
  ["1e-7", "1e-7"],
])("%s is shown as %s", (plain, shown) => expect(grouped(plain)).toBe(shown));

test.each([
  ["3,50,000", "350000"],
  ["₹ 3,50,000.50", "350000.50"],
  ["Rs. 1,000", "1000"],
  ["INR 20", "20"],
  ["−20", "-20"],
  ["12a", null],
  ["1.2.3", null],
])("%s is read as %s", (text, plain) => expect(ungrouped(text)).toBe(plain));

test("a half-typed number counts as far as it goes", () => {
  expect(["-", ".", "5.", "5.0"].map(settled)).toEqual(["", "", "5", "5.0"]);
});

test("examples are written the same way", () => {
  expect(groupedInside("e.g. 1000000")).toBe("e.g. 10,00,000");
  expect(groupedInside("e.g. 1450.50")).toBe("e.g. 1,450.50");
  expect(groupedInside("NAV of that day")).toBe("NAV of that day");
});
