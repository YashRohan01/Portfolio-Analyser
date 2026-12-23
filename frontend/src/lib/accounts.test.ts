import { expect, test } from "vitest";
import { ACCOUNT } from "../test/accounts";
import { accountColors, colorName, colorOf, freeColor } from "./accounts";
import { barColors, partColors, REST } from "./partColors";

test("a colour is named where it has a name", () => {
  expect(colorName("#e5484d")).toBe("Red");
  expect(colorName("#2dd4bf")).toBe("#2DD4BF");
});

test("a new account starts with a colour that is still free", () => {
  const accounts = ["#3E63DD", "#F76B15"].map((color, index) => ({ ...ACCOUNT, id: String(index), color }));
  expect(accounts.map(colorOf)).not.toContain(freeColor(accounts));
});

test("a split by account uses the colours of the accounts", () => {
  expect(accountColors([{ ref: "1" }, { ref: null }], [{ ...ACCOUNT, color: "#F5D90A" }])).toEqual(["#F5D90A", undefined]);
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
