import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import { MUTUAL_FUND } from "../lib/assets";
import {
  analysisOutline,
  assetRowsOutline,
  fundAnalysisOutline,
  holdingsOutline,
  insightsOutline,
  sipsOutline,
  summaryOutline,
  upcomingOutline,
} from "../lib/outlines";
import { forgetPlaces } from "../lib/place";
import { fakeApi } from "../test/render";
import { FundsPage } from "./FundsPage";
import { PortfolioPage } from "./PortfolioPage";

afterEach(() => {
  forgetPlaces();
  vi.unstubAllGlobals();
});

const ANALYSIS = fundAnalysisOutline.make({ ...fundAnalysisOutline.first, funds: 0, overlaps: 0 });
const SUMMARY = summaryOutline(MUTUAL_FUND).make({ holdings: 2, known: 0 });
const ANSWERS = {
  "GET /portfolio/summary": SUMMARY,
  "GET /investments/kinds": [],
  "GET /portfolio/holdings": holdingsOutline.make({ ...holdingsOutline.first, total: 2 }),
  "GET /portfolio/upcoming": { ...upcomingOutline.make({ total: 2, soon: 1, overdue: 0 }), soon: 1 },
  "GET /portfolio/insights": insightsOutline.make(insightsOutline.first),
  "GET /portfolio/analysis": analysisOutline.make(analysisOutline.first),
  "GET /portfolio/analysis/inside": { total: 0, items: [], held: 0 },
  "GET /portfolio/allocation": { asset_type: [], category: [], issuer: [], holding: [] },
  "GET /portfolio/timeline": { points: [], benchmarks: [], period: null },
  "GET /portfolio/timeline/by-holding": [],
  "GET /sips": { ...sipsOutline.make({ total: 1, bought: 0 }), any_bought: false },
  "GET /portfolio/fund-analysis": ANALYSIS,
  "GET /portfolio/fund-analysis/costs": { funds: [], fund_count: 2, yearly_cost: null, expense_ratio: null },
};

function go(address: string, page: React.ReactNode, answers: Record<string, unknown> = {}) {
  const sent = fakeApi({ ...ANSWERS, ...answers });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[address]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
  return sent;
}

test("SIPs are a tab of the portfolio, with an address of their own", async () => {
  go("/portfolio?tab=sips", <PortfolioPage />);
  expect(await screen.findByRole("heading", { name: "Your SIPs" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "SIPs" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("button", { name: "Set up a SIP" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
  expect(screen.queryByRole("heading", { name: "Your SIPs" })).not.toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Add transaction" })).toBeInTheDocument();
});

test("SIPs are separated by kind, with the recurring deposits beside them", async () => {
  const deposits = assetRowsOutline.make({ total: 1 });
  const sent = go("/portfolio?tab=sips", <PortfolioPage />, {
    "GET /sips": (_: unknown, url: URL) =>
      url.searchParams.get("kind") === "ETF" ? { total: 0, items: [], any_bought: false } : ANSWERS["GET /sips"],
    "GET /investments": {
      total: 1,
      items: [
        { ...deposits.items[0], name: "Car deposit", instalment: "5000", rate: "6.75", closed_on: null, maturity_date: "2099-01-01" },
      ],
    },
  });
  const parts = within(await screen.findByRole("tablist", { name: "Kinds of SIPs" }));
  expect(parts.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "All SIPs",
    "Mutual funds",
    "Stocks",
    "ETFs",
    "Recurring deposits",
  ]);
  await userEvent.click(parts.getByRole("tab", { name: "Mutual funds" }));
  expect(await screen.findByRole("heading", { name: "SIPs in mutual funds" })).toBeInTheDocument();
  await userEvent.click(parts.getByRole("tab", { name: "ETFs" }));
  expect(await screen.findByText("No SIP in an ETF yet")).toBeInTheDocument();
  await userEvent.click(parts.getByRole("tab", { name: "Recurring deposits" }));
  const row = (await screen.findByRole("link", { name: "Car deposit" })).closest("tr")!;
  expect(row).toHaveTextContent("₹5,000 every month, 6.75%");
  expect(row).toHaveTextContent("Running");
  expect(sent.some(({ url }) => /\/investments\?kind=BANK_RD&kind=PO_RD/.test(url))).toBe(true);
});

test("the warning stays beside the tabs, whichever is open", async () => {
  go("/portfolio", <PortfolioPage />);
  const warning = await screen.findByText(/less than 5 days away/);
  expect(warning.closest(".tab-line")).toContainElement(screen.getByRole("tablist", { name: "Investments" }));
  expect(screen.queryByRole("heading", { name: "Largest holdings" })).not.toBeInTheDocument();
  await userEvent.click(within(warning).getByRole("button", { name: "See them" }));
  expect(screen.getByRole("tab", { name: /Upcoming/ })).toHaveAttribute("aria-selected", "true");
  expect(warning).toBeInTheDocument();
  expect(within(warning).queryByRole("button")).not.toBeInTheDocument(); // it is open already
});

test("all holdings are on the main page, with a part for each kind that is owned", async () => {
  const sent = go("/portfolio?tab=holdings", <PortfolioPage />, {
    "GET /portfolio/summary": { ...SUMMARY, by_asset_type: { STOCK: SUMMARY.total, MUTUAL_FUND: SUMMARY.total } },
    "GET /investments/kinds": [
      { key: "BANK_FD", name: "Fixed deposits", count: 1 },
      { key: "BANK_RD", name: "Recurring deposits", count: 1 },
    ],
  });
  const parts = within(await screen.findByRole("tablist", { name: "Kinds of holdings" }));
  await parts.findByRole("tab", { name: "Recurring deposits" });
  expect(parts.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
    "All",
    "Mutual funds",
    "Stocks and ETFs",
    "Fixed deposits",
    "Recurring deposits",
  ]);
  expect(within(screen.getByRole("tablist", { name: "Investments" })).queryByRole("tab", { name: "Holdings" })).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "All holdings" })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Filter by name"), "alpha");
  await userEvent.click(parts.getByRole("tab", { name: "Fixed deposits" }));
  expect(screen.getByRole("heading", { name: "Fixed deposits" })).toBeInTheDocument();
  expect(screen.getByLabelText("Filter by name")).toHaveValue(""); // each part has a filter of its own
  await vi.waitFor(() =>
    expect(sent.some(({ url }) => /asset_type=INVESTMENT.*sort=value&ascending=false.*kind=BANK_FD/.test(url))).toBe(true),
  );
});

test("the list of funds says how each one is doing and what it costs", async () => {
  go("/funds", <FundsPage />, {
    "GET /portfolio/fund-analysis": {
      ...ANALYSIS,
      funds: [
        {
          ref: "1",
          name: "Alpha Fund",
          invested: "4000",
          value: "5000",
          day_change: "-50",
          day_change_ratio: "-0.0095",
          yearly_return: 0.12,
        },
        { ref: "2", name: "Beta Fund", invested: "4000", value: "3000", day_change: null, day_change_ratio: null, yearly_return: null },
      ],
      overlaps: [{ first: "Alpha", second: "Beta", share: 0.42 }],
    },
    "GET /portfolio/fund-analysis/costs": {
      funds: [{ ref: "1", expense_ratio: 0.75 }],
      fund_count: 3,
      yearly_cost: "37.50",
      expense_ratio: 0.75,
    },
  });
  const table = within((await screen.findByRole("link", { name: "Alpha Fund" })).closest("table")!);
  expect(table.getAllByRole("columnheader").map((head) => head.textContent)).toEqual(
    expect.arrayContaining(["Fund", "Current (invested)", "Returns", "1 day change", "XIRR", "Expense ratio"]),
  );
  const [, alpha, beta] = table.getAllByRole("row");
  expect(within(alpha).getByText("(₹4,000)").closest("td")).toHaveTextContent("₹5,000(₹4,000)");
  expect(within(alpha).getByText("+₹1,000").closest("td")).toHaveTextContent("+25.00%");
  expect(within(beta).getByText("−₹1,000").closest("td")).toHaveClass("down");
  expect(within(alpha).getByText("₹5,000").closest("td")).toHaveClass("up");
  expect(within(alpha).getByText("−0.95%")).toHaveClass("down");
  expect(alpha).toHaveTextContent("+12.00%");
  expect(await within(alpha).findByText("0.75%")).toBeInTheDocument();
  expect(within(beta).getByText("₹3,000").closest("td")).toHaveClass("down");
  expect(screen.getByText("Alpha and Beta").closest("li")).toHaveTextContent("42%");
  expect(screen.getByText("0.75% on average, known for 1 of 3")).toBeInTheDocument();
});

test("the cost is left out when no expense ratio is known", async () => {
  go("/funds", <FundsPage />);
  expect(await screen.findByRole("heading", { name: "Funds that are alike" })).toBeInTheDocument();
  expect(screen.getByText("Needs two funds whose shares are known.")).toBeInTheDocument();
  await vi.waitFor(() => expect(screen.queryByText("Cost a year")).not.toBeInTheDocument());
});
