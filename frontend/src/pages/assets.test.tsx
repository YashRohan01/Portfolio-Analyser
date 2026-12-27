import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import type { AssetKind, AssetOverview, AssetRow } from "../api/assets";
import { kindLink, kindOf } from "../lib/assets";
import { assetKindOutline, assetOverviewOutline, assetRowsOutline } from "../lib/outlines";
import { fakeApi } from "../test/render";
import { AssetKindPage } from "./AssetKindPage";
import { AssetsPage } from "./AssetsPage";

afterEach(() => vi.unstubAllGlobals());

const OVERVIEW: AssetOverview = {
  ...assetOverviewOutline.make({ kinds: 0, count: 2, closed: 1, places: 0, maturities: 0, contributions: 0, rate: 1 }),
  places: ["HDFC Bank", "SBI"],
  kinds: [
    {
      key: "BANK_FD",
      name: "Fixed deposits",
      count: 1,
      invested: "100000",
      value: "110000",
      total_gain: "10000",
      gain_ratio: "0.1",
      share: "0.6",
    },
    { key: "PPF", name: "PPF", count: 1, invested: "50000", value: "70000", total_gain: "20000", gain_ratio: "0.4", share: "0.4" },
  ],
};
const KINDS = [
  { key: "BANK_FD", name: "Fixed deposits", count: 2 },
  { key: "PPF", name: "PPF", count: 1 },
];
const type = (more: Partial<AssetKind>): AssetKind => ({
  ...assetKindOutline("").make({ method: 0, short: 5, about: 5, rates: 0 }),
  ...more,
});
const TYPES = [
  type({ key: "BANK_FD", short: "Fixed deposits", method: "DEPOSIT" }),
  type({ key: "PPF", short: "PPF", method: "ACCOUNT", rates: [{ since: "2020-04-01", rate: "7.1" }] }),
  type({ key: "GOLD_COIN", short: "Gold coins and bars", method: "UNITS", unit: "gram", group: "Gold, silver and metals" }),
];
const GRAPHS = {
  "GET /portfolio/timeline": { points: [], benchmarks: [], period: null },
  "GET /portfolio/timeline/by-holding": [],
  "GET /portfolio/allocation": { asset_type: [], category: [], issuer: [], holding: [] },
  "GET /portfolio/holdings": { total: 0, items: [], held: 0, categories: [] },
  "GET /investments/kinds": KINDS,
  "GET /investments/types": TYPES,
};
const row = (more: Partial<AssetRow>): AssetRow => ({ ...assetRowsOutline.make({ total: 1, rows: 1 }).items[0], values: {}, ...more });

function go(address: string, answers: Parameters<typeof fakeApi>[0]) {
  const sent = fakeApi({ ...GRAPHS, ...answers });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[address]}>
        <Routes>
          <Route path="/assets" element={<AssetsPage />} />
          <Route path="/assets/kinds/:kind" element={<AssetKindPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return sent;
}

test("the address of a type leads back to it", () => {
  expect(kindLink("GOLD_COIN")).toBe("/assets/kinds/gold-coin");
  expect(kindOf("gold-coin")).toBe("GOLD_COIN");
});

test("a filter goes for the figures, the graphs and the list, and can be cleared", async () => {
  const sent = go("/assets", {
    "GET /investments/overview": (_: unknown, url: URL) => (url.searchParams.has("place") ? { ...OVERVIEW, kinds: [] } : OVERVIEW),
  });
  expect(await screen.findByRole("link", { name: "Fixed deposits" })).toHaveAttribute("href", "/assets/kinds/bank-fd");
  await userEvent.click(screen.getByRole("combobox", { name: "Type" }));
  await userEvent.click(screen.getByRole("option", { name: "PPF" }));
  const paths = [
    "/investments/overview",
    "/portfolio/timeline",
    "/portfolio/timeline/by-holding",
    "/portfolio/allocation",
    "/portfolio/holdings",
  ];
  await vi.waitFor(() => {
    for (const path of paths) expect(sent.some(({ call, url }) => call === `GET ${path}` && url.includes("kind=PPF"))).toBe(true);
  });
  await userEvent.click(screen.getByRole("combobox", { name: "Held at" }));
  await userEvent.click(screen.getByRole("option", { name: "SBI" }));
  expect(await screen.findByText("Nothing you own matches these filters")).toBeVisible();
  await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByRole("link", { name: "PPF" })).toBeVisible();
});

test("without any assets the page says how to begin", async () => {
  go("/assets", { "GET /investments/overview": { ...OVERVIEW, kinds: [], closed: 0, places: [] }, "GET /investments/kinds": [] });
  expect(await screen.findByText("Add deposits, provident funds, bonds, gold and more")).toBeVisible();
  expect(screen.queryByRole("combobox")).toBeNull();
});

test("PPF shows how much may still be paid in", async () => {
  go("/assets/kinds/ppf", {
    "GET /investments/overview": { ...OVERVIEW, yearly_limit: "150000", paid_this_year: "60000", average_rate: "7.1" },
    "GET /investments": { total: 1, items: [row({ id: "9", name: "Pension", institution: "SBI", paid_this_year: "60000" })] },
  });
  expect(await screen.findByText("₹90,000 more is allowed until 31 March")).toBeVisible();
  expect(await screen.findByRole("link", { name: "Pension" })).toHaveAttribute("href", "/assets/9");
  expect(screen.getByRole("columnheader", { name: "Paid in this year" })).toBeVisible();
  expect(screen.queryByRole("columnheader", { name: "You hold" })).toBeNull();
  expect(screen.getByText("7.1% since 1 Apr 2020")).toBeVisible();
});

test("gold shows its weight and price instead of a rate", async () => {
  go("/assets/kinds/gold-coin", {
    "GET /investments/overview": { ...OVERVIEW, average_rate: null, units: "30", totals: { ...OVERVIEW.totals, value: "330000" } },
    "GET /investments": {
      total: 1,
      items: [row({ units: "30", price: "11000", rate: null, maturity_date: null, institution: "Tanishq" })],
    },
  });
  expect(await screen.findByText("30 grams", { selector: "dl.stats dd" })).toBeVisible();
  expect(screen.getByText("₹11,000 a gram on average")).toBeVisible();
  const table = await screen.findByRole("table");
  expect(within(table).queryByRole("columnheader", { name: "Rate" })).toBeNull();
  expect(within(table).getByRole("columnheader", { name: "Latest price" })).toBeVisible();
});

test("an address that names no type says so", async () => {
  go("/assets/kinds/tulips", { "GET /investments/overview": OVERVIEW });
  expect(await screen.findByText("There is no such type of asset")).toBeVisible();
});
