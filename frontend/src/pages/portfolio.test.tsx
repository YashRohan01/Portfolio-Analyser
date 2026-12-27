import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import { MUTUAL_FUND } from "../lib/assets";
import {
  analysisOutline,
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
const ANSWERS = {
  "GET /portfolio/summary": summaryOutline(MUTUAL_FUND).make({ holdings: 2, known: 0 }),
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
  fakeApi({ ...ANSWERS, ...answers });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[address]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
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

const check = { value: "5000", is_new: false, yearly_return: null, benchmark: null, benchmark_return: null };

test("the analysis puts each fund next to its index and says what it costs", async () => {
  go("/funds", <FundsPage />, {
    "GET /portfolio/fund-analysis": {
      ...ANALYSIS,
      funds: [
        { ...check, ref: "1", name: "Alpha Fund", yearly_return: 0.12, benchmark: "Nifty 50", benchmark_return: 0.1 },
        { ...check, ref: "2", name: "Beta Fund", is_new: true },
        { ...check, ref: "3", name: "Gold Fund" },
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
  const [, alpha, beta, gold] = table.getAllByRole("row");
  expect(alpha).toHaveTextContent("Against the Nifty 50");
  expect(alpha).toHaveTextContent("+2.0%");
  expect(await within(alpha).findByText("0.75%")).toBeInTheDocument();
  expect(beta).toHaveTextContent("Held for less than a year");
  expect(gold).toHaveTextContent("No index to compare with");
  expect(screen.getByText("Alpha and Beta").closest("li")).toHaveTextContent("42%");
  expect(screen.getByText("0.75% on average, known for 1 of 3")).toBeInTheDocument();
});

test("the cost is left out when no expense ratio is known", async () => {
  go("/funds", <FundsPage />);
  expect(await screen.findByRole("heading", { name: "Funds that are alike" })).toBeInTheDocument();
  expect(screen.getByText("Needs two funds whose shares are known.")).toBeInTheDocument();
  await vi.waitFor(() => expect(screen.queryByText("Cost a year")).not.toBeInTheDocument());
});
