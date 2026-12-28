import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { HoldingsPie } from "./HoldingsPie";
import { fakeApi, show } from "../test/render";
import { WhatYouOwn } from "./WhatYouOwn";

const part = (name: string, value: string, invested: string, count = 1) => ({ name, value, invested, count });
const ANALYSIS = {
  value: "1000",
  invested: "800",
  kinds: [part("Equity", "750", "400"), part("Debt", "250", "400")],
  instruments: [part("Mutual funds", "750", "400", 2), part("Fixed deposit (FD)", "250", "400")],
  sizes: [part("Large", "600", "320", 100), part("Small", "150", "80", 1)],
  debt: [part("Bank deposits", "250", "400")],
  indexes: [],
  funds: 2,
  funds_known: 1,
  month: "2026-11-30",
  credit: "Data: Capital Friends",
  credit_url: "https://example.com",
};
const HDFC = {
  name: "HDFC Bank Limited",
  isin: "INE040A01034",
  symbol: "HDFCBANK.NS",
  detail: "Banks",
  size: "Large",
  value: "500",
  invested: "300",
  share: "0.5",
  funds: 2,
  direct: true,
};
const fund = (scheme_code: number, name: string, weight: string, yours: string | null = null) => ({
  scheme_code,
  name,
  weight,
  month: "2026-11-30",
  yours,
});
const serve = (analysis = ANALYSIS) =>
  fakeApi({
    "GET /portfolio/analysis": analysis,
    "GET /logos/source": { client_id: null },
    "GET /portfolio/analysis/inside": (_: unknown, url: URL) => {
      const items = url.searchParams.get("group") === "equity" && !url.searchParams.get("q") ? [HDFC] : [];
      return { total: items.length, items, held: 1 };
    },
    "GET /portfolio/analysis/inside/INE040A01034/funds": {
      total: 2,
      items: [fund(1, "Bank Fund", "32.5"), fund(2, "My Fund", "9.1", "400")],
      mine: [fund(2, "My Fund", "9.1", "400")],
      funds_checked: 616,
      credit: "Data: Capital Friends",
      credit_url: "https://example.com",
    },
  });
afterEach(() => vi.unstubAllGlobals());

const card = (title: string) => within(screen.getByRole("heading", { name: title }).closest("section")!);

test("shows each split with its money, and leaves out what is empty", async () => {
  serve();
  show(<WhatYouOwn />);
  await userEvent.click(await screen.findByText("Charts"));
  await screen.findByRole("heading", { name: "Equity, debt and more" });
  expect(card("Equity, debt and more").getByText("75%")).toBeInTheDocument();
  expect(card("Large, mid and small companies").getByText(/100 stocks/)).toBeInTheDocument();
  expect(card("Large, mid and small companies").getByText(/^1 stock,/)).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Indexes you follow" })).not.toBeInTheDocument();
  expect(screen.getByText(/1 of your 2 funds is not known yet/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Money you put in" }));
  expect(card("Equity, debt and more").getAllByText("50%")).toHaveLength(2);
});

test("a click on a stock lists the funds that hold it, the user's own first", async () => {
  serve();
  show(<WhatYouOwn />);
  expect(await screen.findByText("directly and through 2 funds")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "HDFC Bank Limited" }));
  const dialog = within(await screen.findByRole("dialog"));
  await waitFor(() => expect(dialog.getAllByRole("table")).toHaveLength(2));
  const [mine, all] = dialog.getAllByRole("table").map((table) => within(table).getAllByRole("link"));
  expect(mine.map((link) => link.textContent)).toEqual(["My Fund"]);
  expect(all.map((link) => link.textContent)).toEqual(["Bank Fund", "My Fund"]);
  expect(dialog.getByText(/you own this fund/)).toBeInTheDocument();
  expect(dialog.getByText(/2 of the 616 funds/)).toBeInTheDocument();
  expect(dialog.getByRole("link", { name: "Open its page" })).toHaveAttribute("href", "/stocks/HDFCBANK.NS");
});

test("a search without a match offers the way back", async () => {
  serve();
  show(<WhatYouOwn />);
  await userEvent.type(await screen.findByRole("searchbox", { name: "Search by name or industry" }), "zzz");
  await userEvent.click(await screen.findByRole("button", { name: "Clear the filter" }));
  expect(await screen.findByRole("button", { name: "HDFC Bank Limited" })).toBeInTheDocument();
});

test("the dashboard pie changes its split without asking again", async () => {
  const sent = serve();
  show(<HoldingsPie />);
  await userEvent.click(await screen.findByRole("button", { name: "Company size" }));
  expect(within(screen.getByRole("list", { name: "Asset mix" })).getByText("Large companies")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Index" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Holdings analysis" })).toHaveAttribute("href", "/analysis?tool=own");
  expect(sent).toHaveLength(1);
});
