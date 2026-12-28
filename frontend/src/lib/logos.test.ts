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
  // Brandfetch has a wide logo but no icon of some fund houses, such as DSP
  expect(logoAddresses("Edelweiss Liquid Fund", null, "a&b")).toEqual([
    "https://cdn.brandfetch.io/domain/edelweissmf.com/w/96/h/96/fallback/404/icon?c=a%26b",
    "https://cdn.brandfetch.io/domain/edelweissmf.com/w/96/h/96/theme/dark/fallback/404/icon?c=a%26b",
    "https://cdn.brandfetch.io/domain/edelweissmf.com/w/192/h/96/theme/dark/fallback/404/logo?c=a%26b",
  ]);
  expect(logoAddresses("ITC Limited", "INE154A01025", "id")[0]).toContain("/isin/INE154A01025/");
});

// Every fund house in AMFI's list of 27 December 2026 with a website of its own
const HOUSES = ["360 ONE Mutual Fund", "ASK MUTUAL FUND", "Abakkus Mutual Fund", "Aditya Birla Sun Life Mutual Fund", "AlphaGrep Mutual Fund", "Angel One Mutual Fund", "Axis Mutual Fund", "Bajaj Finserv Mutual Fund", "Bandhan Mutual Fund", "Bank of India Mutual Fund", "Baroda BNP Paribas Mutual Fund", "Canara Robeco Mutual Fund", "Capitalmind Mutual Fund", "Carnelian Mutual Fund", "Choice Mutual Fund", "DSP Mutual Fund", "Edelweiss Mutual Fund", "Franklin Templeton Mutual Fund", "Groww Mutual Fund", "HDFC Mutual Fund", "HSBC Mutual Fund", "Helios Mutual Fund", "ICICI Prudential Mutual Fund", "ITI Mutual Fund", "Invesco Mutual Fund", "JM Financial Mutual Fund", "Jio BlackRock Mutual Fund", "Kotak Mahindra Mutual Fund", "LIC Mutual Fund", "Mahindra Manulife Mutual Fund", "Mirae Asset Mutual Fund", "Monarch Mutual Fund", "Motilal Oswal Mutual Fund", "NJ Mutual Fund", "Navi Mutual Fund", "Nippon India Mutual Fund", "Old Bridge Mutual Fund", "PGIM India Mutual Fund", "PPFAS Mutual Fund", "Quantum Mutual Fund", "SBI Mutual Fund", "Samco Mutual Fund", "Shriram Mutual Fund", "Sundaram Mutual Fund", "Tata Mutual Fund", "Taurus Mutual Fund", "The Wealth Company Mutual Fund", "Trust Mutual Fund", "UTI Mutual Fund", "Unifi Mutual Fund", "Union Mutual Fund", "WhiteOak Capital Mutual Fund", "Zerodha CASE Mutual Fund", "quant Mutual Fund"];

test.each(HOUSES)("%s has a logo", (house) => {
  expect(logoAddresses(house, null, "id")).not.toEqual([]);
});

// Funds whose names don't have the name of their house in full
test.each([
  ["Nippon India ETF Gold BeES", "Nippon India Mutual Fund"],
  ["NIP IND ETF NIFTY BEES", "Nippon India Mutual Fund"],
  ["CPSE ETF", "Nippon India Mutual Fund"],
  ["Reliance Interval Fund - II - Series 1", "Nippon India Mutual Fund"],
  ["MOTILALAMC - MOVALUE", "Motilal Oswal Mutual Fund"],
  ["BHARAT Bond ETF - April 2033", "Edelweiss Mutual Fund"],
  ["BHARAT 22 ETF", "ICICI Prudential Mutual Fund"],
  ["360 ONE QUANT FUND", "360 ONE Mutual Fund"],
  ["ITI Banking & PSU Debt Fund", "ITI Mutual Fund"],
  ["TRUSTMF CORPORATE BOND FUND", "Trust Mutual Fund"],
  ["Union Corporate Bond Fund", "Union Mutual Fund"],
  ["JM Money Market Fund", "JM Financial Mutual Fund"],
  ["Templeton India Value Fund", "Franklin Templeton Mutual Fund"],
  ["MahindraManulife Banking & Financial Services Fund", "Mahindra Manulife Mutual Fund"],
  ["ASK Liquid Fund", "ASK MUTUAL FUND"],
  ["IDFC FIXED TERM PLAN SERIES - 167", "Bandhan Mutual Fund"],
])("%s has the logo of %s", (fund, house) => {
  expect(logoAddresses(fund, null, "id")).toEqual(logoAddresses(house, null, "id"));
});

test("a second place is asked for Nippon India and Motilal Oswal", () => {
  const icons = (name: string) => logoAddresses(name, null, "id").filter((one) => one.includes("/w/96/h/96/fallback/404/icon"));
  expect(icons("Nippon India Small Cap Fund")[1]).toContain("/isin/INE298J01013/");
  expect(icons("Motilal Oswal Midcap Fund")[1]).toContain("/domain/motilaloswalgroup.com/");
  expect(logoAddresses("Reliance Power Limited", null, "id")).toEqual([]);
});

test("Nippon India has the icon of its own website first, also without a client ID", () => {
  const icon = "https://mf.nipponindiaim.com/SiteCollectionImages/SiteImages/favicon.ico";
  expect(logoAddresses("Nippon India Large Cap Fund - Direct Plan - Growth Option", "INF204K01XI3", "id")[0]).toBe(icon);
  expect(logoAddresses("Nippon India Large Cap Fund")).toEqual([icon]);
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
