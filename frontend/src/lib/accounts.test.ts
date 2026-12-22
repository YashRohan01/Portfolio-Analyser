import { expect, test } from "vitest";
import { ACCOUNT } from "../test/accounts";
import { accountColors, colorName, colorOf, freeColor } from "./accounts";
import { barColors, partColors, REST } from "./partColors";

test("an account keeps the colour that was picked, or gets one that never changes", () => {
  expect(colorOf({ id: 1, color: "#E5484D" })).toBe("#E5484D");
  expect(colorOf({ id: 1, color: null })).toBe(colorOf({ id: 1, color: null }));
  expect(colorOf({ id: 1, color: null })).not.toBe(colorOf({ id: 2, color: null }));
});

test("a colour is named where it has a name", () => {
  expect(colorName("#e5484d")).toBe("Red");
  expect(colorName("#2dd4bf")).toBe("#2DD4BF");
});

test("a new account starts with a colour that is still free", () => {
  const accounts = [1, 2, 3].map((id) => ({ ...ACCOUNT, id }));
  expect(accounts.map(colorOf)).not.toContain(freeColor(accounts));
});

test("a split by account uses the colours of the accounts", () => {
  expect(accountColors([{ ref: 1 }, { ref: null }], [{ ...ACCOUNT, color: "#F5D90A" }])).toEqual(["#F5D90A", undefined]);
});

test("equity and debt keep their colours whatever their order", () => {
  const [equity, debt] = partColors(["Equity", "Debt"]);
  expect(partColors(["Debt", "Equity"])).toEqual([debt, equity]);
});

test("a ring greys out what is beyond its colours, while bars start over", () => {
  const names = Array.from({ length: 8 }, (_, index) => `Part ${index}`);
  expect(partColors(names)[7]).toBe(REST);
  expect(barColors(names)).not.toContain(REST);
  expect(barColors(names)[6]).not.toBe(barColors(names)[5]);
});
