import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { onlyThese, toFilter } from "../lib/comparison";
import { fakeApi, show } from "../test/render";
import { AnalysisPage } from "./AnalysisPage";

afterEach(() => vi.unstubAllGlobals());

const ALPHA = { key: "MUTUAL_FUND:100", name: "Alpha Fund - Direct Plan - Growth" };
const BETA = { key: "MUTUAL_FUND:200", name: "Beta Fund" };
const GAMMA = { key: "MUTUAL_FUND:300", name: "Gamma Fund" };
const item = (thing: typeof ALPHA, more: object = {}) => ({
  ...thing,
  is_owned: true,
  amount: "1000",
  share: "0.5",
  companies: 40,
  only_here: 0.25,
  is_known: true,
  ...more,
});
const part = (key: string, name: string, score: number) => ({
  key,
  name,
  score,
  counts_for: 0.5,
  detail: `Detail of ${key}`,
  how: `How ${key} works`,
  is_good: score >= 60,
});
const REPORT = {
  score: 65,
  parts: [part("companies", "Spread across companies", 90), part("overlap", "Little overlap", 40)],
  amount: "2000",
  items: [item(ALPHA), item(BETA), item(GAMMA)],
  item_count: 3,
  funds: 3,
  funds_known: 3,
  month: "2026-11",
  company_count: 70,
  shared_count: 1,
  shared_money: 0.4,
  effective_companies: 30.4,
  average_overlap: 0.2,
  pairs: [{ first: ALPHA, second: BETA, share: 0.4, companies: 1 }],
  pair_count: 3,
  largest: [{ name: "HDFC Bank", value: "800", share: "0.4" }],
  kinds: [{ name: "Equity", value: "2000", share: "1" }],
  sizes: [{ name: "Large", value: "2000", share: "1" }],
  industries: [{ name: "Banks", value: "800", share: "0.4" }],
  credit: "Capital Friends",
  credit_url: "https://example.com",
};
const company = (name: string, holders: { name: string; weight: number }[]) => ({
  name,
  isin: name,
  industry: "Banks",
  amount: "800",
  share: "0.4",
  holders,
  holder_count: holders.length,
});
const serve = (report: (url: URL) => unknown = () => REPORT) =>
  fakeApi({
    "GET /portfolio/diversity": (_: unknown, url: URL) => report(url),
    "GET /portfolio/diversity/companies": (_: unknown, url: URL) => ({
      total: 1,
      items: [
        url.searchParams.get("shared") === "true"
          ? company("HDFC Bank", [
              { name: ALPHA.name, weight: 0.5 },
              { name: BETA.name, weight: 0.4 },
            ])
          : company("Infosys", [{ name: BETA.name, weight: 0.3 }]),
      ],
    }),
    "GET /portfolio/holdings": {
      total: 1,
      held: 1,
      categories: [],
      items: [{ asset_type: "MUTUAL_FUND", ref: "100", name: ALPHA.name, value: "1000", issuer: null, is_open: true }],
    },
    "GET /mf/search": {
      total: 2,
      items: [
        { scheme_code: 100, scheme_name: ALPHA.name, fund_house: null, category: "Flexi Cap", latest_nav: null, latest_nav_date: null },
        { scheme_code: 300, scheme_name: GAMMA.name, fund_house: null, category: "Flexi Cap", latest_nav: null, latest_nav_date: null },
      ],
    },
    "GET /logos/source": { client_id: null },
  });
const card = (title: string) => within(screen.getByRole("heading", { name: title }).closest("section")!);

test("the whole portfolio is judged first, with what is good and what is not", async () => {
  const sent = serve();
  show(<AnalysisPage />);
  expect(await screen.findByText("65")).toBeInTheDocument();
  expect(card("What spreads it well").getByText("Detail of companies")).toBeInTheDocument();
  expect(card("What holds it back").getByText("Detail of overlap")).toBeInTheDocument();
  expect(sent.find(({ call }) => call === "GET /portfolio/diversity")!.url).toMatch(/diversity$/);
});

test("the i button says how a part is worked out, also by keyboard", async () => {
  serve();
  show(<AnalysisPage />);
  const info = await screen.findByRole("button", { name: "How this is worked out: Little overlap" });
  expect(info).toHaveAccessibleDescription("How overlap works");
  const box = screen.getByText("How overlap works");
  const showPopover = vi.fn();
  box.showPopover = showPopover;
  box.hidePopover = vi.fn();
  await userEvent.hover(info);
  expect(showPopover).toHaveBeenCalledTimes(1);
  await userEvent.keyboard("{Escape}");
  await userEvent.unhover(info);
  expect(box.hidePopover).toHaveBeenCalled();
});

test("one holding can be compared with a fund that isn't owned, for any amount", async () => {
  const sent = serve();
  show(<AnalysisPage />);
  await screen.findByText("65");
  await userEvent.click(screen.getByRole("button", { name: "I choose" }));
  expect(screen.getByRole("heading", { name: "Pick what to compare" })).toBeInTheDocument();
  const search = screen.getByRole("combobox", { name: "Add an investment or fund" });
  await userEvent.type(search, "fund");
  await userEvent.click(await screen.findByRole("option", { name: /Alpha Fund.*Yours/ }));
  await userEvent.type(search, "fund");
  await userEvent.click(await screen.findByRole("option", { name: /Gamma Fund/ }));
  const amount = screen.getByRole("textbox", { name: /Amount to count/ });
  await userEvent.clear(amount);
  await userEvent.type(amount, "50000");
  await waitFor(() => {
    const url = new URL(sent.filter(({ call }) => call === "GET /portfolio/diversity").at(-1)!.url, "http://test");
    expect(Object.fromEntries(url.searchParams)).toEqual({ own: "CHOSEN", holding: "MUTUAL_FUND:100", fund: "300:50000" });
  });
  await userEvent.click(screen.getByRole("button", { name: `Remove ${GAMMA.name}` }));
  expect(screen.queryByRole("textbox", { name: /Amount to count/ })).not.toBeInTheDocument();
});

test("a pair can be looked at alone", async () => {
  const sent = serve();
  show(<AnalysisPage />);
  await userEvent.click(await screen.findByRole("button", { name: /Compare only these two/ }));
  await waitFor(() => expect(sent.at(-1)!.url).toContain("holding=MUTUAL_FUND%3A100&holding=MUTUAL_FUND%3A200"));
  expect(screen.getByRole("button", { name: "I choose" })).toHaveAttribute("aria-pressed", "true");
});

test("shows the companies they share and those that only one holds", async () => {
  serve();
  show(<AnalysisPage />);
  expect(await screen.findByText("Alpha Fund (50% of it), Beta Fund (40% of it)")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "In only one" }));
  expect(await screen.findByText("Beta Fund (30% of it)")).toBeInTheDocument();
});

test("without shares there is no score, and it says why", async () => {
  serve(() => ({ ...REPORT, score: null, parts: [], company_count: 0, item_count: 1, items: [item(ALPHA)], pairs: [], largest: [] }));
  show(<AnalysisPage />);
  expect(await screen.findByText(/The score needs at least one stock/)).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Same and different companies" })).not.toBeInTheDocument();
});

test("what if shows the score before and after, and leads to the report", async () => {
  serve((url) => (url.searchParams.has("fund") ? { ...REPORT, score: 70 } : REPORT));
  show(<AnalysisPage />);
  await userEvent.click(screen.getByRole("tab", { name: "What if" }));
  await userEvent.type(screen.getByRole("combobox", { name: "Fund" }), "gamma");
  await userEvent.click(await screen.findByRole("option", { name: /Gamma Fund/ }));
  const row = await screen.findByRole("row", { name: /Diversity score/ });
  expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["Diversity score", "65", "70", "+5"]);
  await userEvent.click(screen.getByRole("button", { name: "Open the full report" }));
  await waitFor(() => expect(card("Diversity score").getByText("70")).toBeInTheDocument());
  expect(screen.getByText(GAMMA.name, { selector: ".things *" })).toBeInTheDocument();
});

test("an amount that can't be used yet leaves its fund out", () => {
  const things = [{ ...GAMMA, amount: "" }, ALPHA];
  expect(toFilter({ own: "CHOSEN", things, equally: false })).toEqual({ own: "CHOSEN", holding: [ALPHA.key] });
  expect(toFilter({ own: "ALL", things: [{ ...GAMMA, amount: "5.5" }, ALPHA], equally: true })).toEqual({ fund: ["300:5.5"], equally: true });
});

test("narrowing down to a pair keeps the amount of a fund that isn't owned", () => {
  const gamma = { ...GAMMA, amount: "700" };
  expect(onlyThese({ own: "ALL", things: [gamma], equally: false }, [ALPHA, GAMMA]).things).toEqual([ALPHA, gamma]);
});
