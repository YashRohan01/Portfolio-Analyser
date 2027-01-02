import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Holding } from "../api/portfolio";
import { fakeApi, show } from "../test/render";
import { HoldingsTable } from "./HoldingsTable";
import { choose } from "../test/choose";

const holding = (name: string, category: string, value: string, gain: string): Holding => ({
  asset_type: "MUTUAL_FUND",
  ref: name,
  name,
  category,
  issuer: null,
  units: "10",
  price: "10",
  price_date: "2024-01-31",
  invested: "100",
  value,
  realised_gain: "0",
  income: "0",
  total_gain: gain,
  gain_ratio: "0.1",
  yearly_return: null,
  share: "0.5",
  trend: [0, 5, 10],
  is_open: true,
});

const HOLDINGS = [
  holding("Alpha", "Mid Cap Fund", "900", "-50"),
  holding("Beta", "Gilt Fund", "1000", "20"),
  holding("Gamma", "Mid Cap Fund", "80", "300"),
];

/** Filters and sorts like the server does. */
function answer(url: URL, all = HOLDINGS) {
  const ask = (name: string) => url.searchParams.get(name) ?? "";
  const key = (ask("sort") || "value") as "value" | "total_gain";
  const items = all
    .filter((item) => item.name.toLowerCase().includes(ask("q")) && (!ask("category") || item.category === ask("category")))
    .sort((a, b) => (Number(b[key]) - Number(a[key])) * (ask("ascending") === "true" ? -1 : 1));
  const offset = Number(ask("offset"));
  return { total: items.length, items: items.slice(offset, offset + 30), held: all.length, categories: ["Gilt Fund", "Mid Cap Fund"] };
}
const serve = (all = HOLDINGS) => fakeApi({ "GET /portfolio/holdings": (_: unknown, url: URL) => answer(url, all) });
afterEach(() => vi.unstubAllGlobals());

const names = () =>
  within(screen.getAllByRole("rowgroup")[1])
    .getAllByRole("link")
    .map((link) => link.textContent);

test("sorts as numbers, largest first, and flips on a second click", async () => {
  serve();
  show(<HoldingsTable />);
  await screen.findByRole("link", { name: "Beta" });
  expect(names()).toEqual(["Beta", "Alpha", "Gamma"]);
  await userEvent.click(screen.getByRole("button", { name: "Gain" }));
  await waitFor(() => expect(names()).toEqual(["Gamma", "Beta", "Alpha"]));
  await userEvent.click(screen.getByRole("button", { name: "Gain" }));
  await waitFor(() => expect(names()).toEqual(["Alpha", "Beta", "Gamma"]));
  expect(screen.getByRole("columnheader", { name: "Gain" })).toHaveAttribute("aria-sort", "ascending");
});

test("filters by name and by category", async () => {
  serve();
  show(<HoldingsTable />);
  await choose(await screen.findByLabelText("Category"), "Mid Cap Fund");
  await waitFor(() => expect(names()).toEqual(["Alpha", "Gamma"]));
  await userEvent.type(screen.getByLabelText("Filter by name"), "gam");
  await waitFor(() => expect(names()).toEqual(["Gamma"]));
  await userEvent.type(screen.getByLabelText("Filter by name"), "zzz");
  expect(await screen.findByText(/None of your 3 investments matches “gamzzz” in Mid Cap Fund/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Clear the filter" }));
  await waitFor(() => expect(names()).toHaveLength(3));
});

test("asks for 30 at a time, and a new filter starts at the first page", async () => {
  const many = Array.from({ length: 45 }, (_, index) => holding(`Fund ${index}`, "Mid Cap Fund", String(1000 - index), "1"));
  const sent = serve(many);
  show(<HoldingsTable />);
  expect(await screen.findByText("1 to 30 of 45")).toBeInTheDocument();
  expect(names()).toHaveLength(30);
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(await screen.findByText("31 to 45 of 45")).toBeInTheDocument();
  await waitFor(() => expect(names()).toHaveLength(15));
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  await userEvent.type(screen.getByLabelText("Filter by name"), "fund 1");
  await waitFor(() => expect(names()[0]).toBe("Fund 1"));
  expect(sent.filter((item) => item.call === "GET /portfolio/holdings").every((item) => item.url.includes("limit=30"))).toBe(true);
});

test("says how much of a fund was bought and sold, and when, once somebody looks", async () => {
  const fund = { ...holding("Alpha", "Mid Cap Fund", "900", "400"), ref: "101" };
  const traded = { units_bought: "100", bought: "1000", units_sold: "40", sold: "500" };
  const row = (id: string, txn_date: string) => ({ id, txn_date, units: "4", invested: "50" });
  const sent = fakeApi({
    "GET /portfolio/holdings": {
      total: 2,
      held: 2,
      categories: [],
      items: [
        { ...fund, traded },
        { ...HOLDINGS[1], traded: { ...traded, units_sold: "0", sold: "0" } },
      ],
    },
    "GET /transactions": { total: 10, items: [row("a", "2026-03-05"), row("b", "2026-02-05")] },
  });
  show(<HoldingsTable assetType="MUTUAL_FUND" detailed />);
  const sold = await screen.findByRole("button", { name: "(40 sold)" });
  expect(screen.getAllByRole("button", { name: "(₹1,000 bought)" })).toHaveLength(2);
  expect(screen.getAllByRole("button", { name: /sold\)/ })).toHaveLength(2); // units and money of the one that was sold
  const asked = () => sent.filter((item) => item.call === "GET /transactions");
  expect(asked()).toHaveLength(0);
  await userEvent.hover(sold);
  expect(await screen.findByText("5 Mar 2026")).toBeInTheDocument();
  expect(screen.getByText(/And 8 earlier/)).toBeInTheDocument();
  expect(asked()[0].url).toContain("scheme_code=101");
  expect(asked()[0].url).toContain("txn_type=SELL");
  await userEvent.unhover(sold);
  expect(screen.queryByText("5 Mar 2026")).not.toBeInTheDocument();
});
