import { expect, test } from "vitest";
import * as outlines from "./outlines";
import { forgetShapes, lastShape, type Outline, rememberShape, type Shape } from "./outlines";

const isOutline = (item: unknown): item is Outline<unknown> => !!item && typeof item === "object" && "measure" in item;
const all: [string, Outline<any>][] = [
  ...Object.entries(outlines).filter((entry): entry is [string, Outline<any>] => isOutline(entry[1])),
  ["one account", outlines.accountOutline("a")],
  ["one statement", outlines.importOutline("a")],
  ["a summary", outlines.summaryOutline()],
  ["one fund", outlines.fundOutline("1")],
  ["one stock", outlines.stockOutline("TCS.NS")],
  ["one SIP", outlines.sipOutline("a")],
  ["upcoming purchases", outlines.purchasesOutline(true)],
  ["one asset", outlines.assetOutline("a")],
  ["a search", outlines.foundOutline("funds", "flexi", 5, true)],
  ["two at once", outlines.together({ sips: outlines.sipsOutline, loans: outlines.loansOutline })],
];

test.each(all)("%s: the outline has what was remembered", (_, { first, measure, make }) => {
  const seen = measure(make(first));
  expect(measure(make(seen))).toEqual(seen);
});

test("only counts and lengths are remembered, never a name or an amount", () => {
  const data = outlines.accountsOutline
    .make(outlines.accountsOutline.first)
    .map((item) => ({ ...item, name: "Secret", balance: "987654" }));
  rememberShape(outlines.accountsOutline, data);
  const kept = JSON.stringify({ ...localStorage });
  expect(kept).not.toMatch(/Secret|987654/);
  expect(lastShape(outlines.accountsOutline)).toMatchObject({ count: 3, "0.name": 6 });
  forgetShapes();
  expect(lastShape(outlines.accountsOutline)).toEqual(outlines.accountsOutline.first);
});

test("the same kind of list is remembered apart for each account", () => {
  const one = outlines.of(outlines.statementOutline, "one");
  const other = outlines.of(outlines.statementOutline, "other");
  rememberShape(one, one.make({ total: 3, rows: 3 }));
  expect(one.make(lastShape(one)).items).toHaveLength(3);
  expect(other.make(lastShape(other)).items).toHaveLength(8);
});

test("something that can't be measured or read never gets in the way of the page", () => {
  rememberShape(outlines.spendingOutline, {} as never);
  localStorage.setItem("page-shapes", "no json");
  const shape: Shape = lastShape(outlines.spendingOutline);
  expect(shape).toEqual(outlines.spendingOutline.first);
});
