import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { Holding } from "../api/portfolio";
import { show } from "../test/render";
import { HoldingsTable } from "./HoldingsTable";

const holding = (name: string, category: string, value: string, gain: string): Holding => ({
  asset_type: "MUTUAL_FUND",
  ref: name,
  name,
  category,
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
  is_open: true,
});

const HOLDINGS = [
  holding("Alpha", "Equity Scheme - Mid Cap Fund", "900", "-50"),
  holding("Beta", "Debt Scheme - Gilt Fund", "1000", "20"),
  holding("Gamma", "Equity Scheme - Mid Cap Fund", "80", "300"),
];

const names = () =>
  within(screen.getAllByRole("rowgroup")[1])
    .getAllByRole("link")
    .map((link) => link.textContent);

test("sorts as numbers, largest first, and flips on a second click", async () => {
  show(<HoldingsTable holdings={HOLDINGS} />);
  expect(names()).toEqual(["Beta", "Alpha", "Gamma"]);
  await userEvent.click(screen.getByRole("button", { name: "Gain" }));
  expect(names()).toEqual(["Gamma", "Beta", "Alpha"]);
  await userEvent.click(screen.getByRole("button", { name: "Gain" }));
  expect(names()).toEqual(["Alpha", "Beta", "Gamma"]);
  expect(screen.getByRole("columnheader", { name: "Gain" })).toHaveAttribute("aria-sort", "ascending");
});

test("filters by name and by category", async () => {
  show(<HoldingsTable holdings={HOLDINGS} />);
  await userEvent.selectOptions(screen.getByLabelText("Category"), "Mid Cap Fund");
  expect(names()).toEqual(["Alpha", "Gamma"]);
  await userEvent.type(screen.getByLabelText("Filter by name"), "gam");
  await waitFor(() => expect(names()).toEqual(["Gamma"]));
  await userEvent.type(screen.getByLabelText("Filter by name"), "zzz");
  expect(await screen.findByText("Nothing matches that filter.")).toBeInTheDocument();
});

test("puts a holding on the graph", async () => {
  const inspect = vi.fn();
  show(<HoldingsTable holdings={HOLDINGS} onInspect={inspect} />);
  await userEvent.click(screen.getByRole("button", { name: "Show Beta on the graph" }));
  expect(inspect).toHaveBeenCalledWith(HOLDINGS[1]);
});
