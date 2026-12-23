import { expect, test } from "vitest";
import { initialsOf, logoAddresses } from "./logos";

test.each([
  ["Fixed deposit (FD), Kotak Mahindra Bank", "/kkbk/symbol.svg"],
  ["Kotak Mahindra Mutual Fund", "/kkbk/symbol.svg"],
  ["BANDHAN Small Cap Fund", "/bdbl/symbol.svg"],
  ["State Bank of India", "/sbin/symbol.svg"],
  ["Bank of India", "/bkid/symbol.svg"],
  ["Tata Consultancy Services Limited", "/tata-consultancy-services/default.svg"],
  ["Mahindra & Mahindra Limited", "/mahindra/default.svg"],
  ["Tata Silver ETF", "/tata/default.svg"],
  ["Netflix", "/netflix/default.svg"],
  ["Apple Music", "/apple/dark.svg"],
  ["Airtel Black", "/airtel/default.svg"],
])("%s has a logo without any set up", (name, end) => {
  expect(logoAddresses(name)[0].endsWith(end)).toBe(true);
});

test("the others need a client ID", () => {
  expect(logoAddresses("Edelweiss Liquid Fund")).toEqual([]);
  expect(logoAddresses("Edelweiss Liquid Fund", null, "a&b")).toEqual([
    "https://cdn.brandfetch.io/domain/edelweissmf.com/w/96/h/96/fallback/404/icon?c=a%26b",
  ]);
  expect(logoAddresses("ITC Limited", "INE154A01025", "id")[0]).toContain("/isin/INE154A01025/");
});

test("words that only look like a company have no logo", () => {
  for (const name of ["Rent", "Gym of my choice", "Primary school"]) expect(logoAddresses(name, null, "id")).toEqual([]);
  expect(logoAddresses("Jio BlackRock Nifty 50 Index Fund")).toEqual([]);
});

test("initials stand in for a missing logo", () => {
  expect(initialsOf("Edelweiss Liquid Fund")).toBe("EL");
  expect(initialsOf("360 ONE")).toBe("3O");
  expect(initialsOf("Tanishq")).toBe("TA");
});
