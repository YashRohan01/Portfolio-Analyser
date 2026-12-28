/**
 * Gets pages ready before they are opened, so a press shows them at once: the page the mouse or a finger is on, and, once
 * the open page is done, those in the menu one after the other.
 *
 * Every question here has the key it has on its page. `e2e/ahead.spec.ts` fails when they are no longer the same.
 */
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { matchPath, useHref } from "react-router-dom";
import { accountsApi } from "../api/accounts";
import { activityApi } from "../api/activity";
import { assetsApi } from "../api/assets";
import { categoriesApi } from "../api/categories";
import { ApiError, PAGE, type PageFilter } from "../api/client";
import { entriesApi } from "../api/entries";
import { ALL_PRIVACY, type FamilyState, familyApi, privacyApi } from "../api/family";
import { goalsApi } from "../api/goals";
import { loansApi } from "../api/loans";
import { type AssetType, type Chosen, type HoldingFilter, portfolioApi } from "../api/portfolio";
import { recurringApi } from "../api/recurring";
import { sipsApi } from "../api/sips";
import { statementsApi } from "../api/statements";
import { stocksApi } from "../api/stocks";
import { wealthApi } from "../api/wealth";
import { periodDates } from "../components/PeriodPicker";
import * as pages from "../pages/lazy";
import { INVESTMENT, MUTUAL_FUND, STOCK } from "./assets";
import { today } from "./format";

type Ask = {
  queryKey: unknown[];
  queryFn: () => Promise<any>;
  staleTime?: number;
  /** What to ask once this is answered. */ then?: (answer: any) => Ask[];
};
type Place = {
  path: string;
  page: { load: () => Promise<unknown> };
  /** What the page asks for when it is opened, the most important first. */
  asks?: (id: string) => Ask[];
};

const one = (queryKey: unknown[], queryFn: () => Promise<unknown>, more: Pick<Ask, "staleTime" | "then"> = {}): Ask => ({
  queryKey,
  queryFn,
  ...more,
});
const list = (key: unknown[], load: (page: PageFilter) => Promise<unknown>, size = PAGE) =>
  one([...key, "page", 0], () => load({ limit: size, offset: 0 }));

const accounts = one(["accounts"], accountsApi.list);
const summary = (type?: AssetType) => one(type ? ["summary", type] : ["summary"], () => portfolioApi.summary(type));
const timeline = (type?: AssetType, name = "", chosen?: Chosen) => {
  const filter = { asset_type: type, ref: undefined, benchmark: ["NIFTY50"] };
  return one(["timeline", name, filter], () => portfolioApi.timeline({ ...filter, ...chosen }));
};
const lines = (type: AssetType, name = "", chosen?: Chosen) =>
  one(["by-holding", name, { asset_type: type }], () => portfolioApi.byHolding({ asset_type: type, ...chosen }));
const holdings = (type?: AssetType, name?: string, chosen?: Chosen) => {
  const filter: HoldingFilter = { asset_type: type, q: "", category: "", sort: "value", ascending: false };
  return list(["holdings", filter, name], (page) => portfolioApi.holdings({ ...filter, ...page, ...chosen }));
};
const analysis = one(["analysis"], portfolioApi.analysis);
const allAssets: Chosen = { kind: [], place: [], state: undefined };
const allAssetsName = JSON.stringify(allAssets);

const EVERY_STOCK = { held: "all", sort: "amount" } as const;
const everybody = { member: [] };
const familyTimeline = { benchmark: ["NIFTY50"] };
const together = [
  one(["family-summary", []], () => familyApi.summary(everybody)),
  one(["timeline", "family ", familyTimeline], () => familyApi.timeline({ ...familyTimeline, ...everybody })),
  one(["allocation", ["family", []]], () => familyApi.allocation(everybody)),
  one(["holdings", "largest", "family", []], () => familyApi.holdings(everybody)),
];
const alone = [list(["family-privacy", ALL_PRIVACY], (page) => privacyApi.holdings({ ...ALL_PRIVACY, ...page }))];

const PLACES: Place[] = [
  { path: "/", page: pages.DashboardPage },
  {
    path: "/wealth",
    page: pages.WealthPage,
    asks: () => {
      const { since, until } = periodDates("THIS", today());
      return [
        one(["wealth"], wealthApi.get),
        accounts,
        one(["wealth-timeline", undefined, undefined], () => wealthApi.timeline({})),
        one(["spending", since, until], () => entriesApi.spending({ since, until })),
        one(["loans"], loansApi.list),
      ];
    },
  },
  {
    path: "/portfolio",
    page: pages.PortfolioPage,
    asks: () => [
      summary(),
      one(["holdings", "largest"], () => portfolioApi.holdings({})),
      list(["upcoming"], portfolioApi.upcoming),
      one(["insights"], portfolioApi.insights),
      timeline(),
      holdings(undefined, "all"),
      analysis,
      one(["allocation", undefined], () => portfolioApi.allocation()),
      one(["inside", "largest shares"], () => portfolioApi.inside({ group: "equity" })),
    ],
  },
  {
    path: "/spending",
    page: pages.SpendingPage,
    asks: () => {
      const { since, until } = periodDates("THIS", today());
      const filter = { q: "", kind: "" as const, account_id: [], since, until };
      return [
        one(["spending", since, until, []], () => entriesApi.spending({ since, until, account_id: [] })),
        list(["entries", filter], (page) => entriesApi.list({ ...filter, ...page })),
        one(["entries", "unsorted"], () => entriesApi.list({ uncategorised: true, limit: 1 })),
      ];
    },
  },
  { path: "/goals", page: pages.GoalsPage, asks: () => [list(["goals"], goalsApi.list)] },
  { path: "/accounts", page: pages.AccountsPage, asks: () => [accounts] },
  { path: "/recurring", page: pages.RecurringPage, asks: () => [list(["recurring"], recurringApi.list)] },
  {
    path: "/funds",
    page: pages.FundsPage,
    asks: () => [
      summary(MUTUAL_FUND),
      timeline(MUTUAL_FUND),
      one(["allocation", MUTUAL_FUND], () => portfolioApi.allocation({ asset_type: MUTUAL_FUND })),
      one(["fund-analysis"], portfolioApi.fundAnalysis),
      one(["fund-costs"], portfolioApi.fundCosts, { staleTime: 3_600_000 }),
    ],
  },
  {
    path: "/stocks",
    page: pages.StocksPage,
    asks: () => [
      summary(STOCK),
      timeline(STOCK),
      holdings(STOCK),
      lines(STOCK),
      list(["stock-transactions", undefined], (page) => stocksApi.transactions(page)),
    ],
  },
  {
    path: "/assets",
    page: pages.AssetsPage,
    asks: () => [
      one(["asset-overview", allAssets], () => assetsApi.overview(allAssets)),
      timeline(INVESTMENT, allAssetsName, allAssets),
      one(["allocation", allAssetsName], () => portfolioApi.allocation({ asset_type: INVESTMENT, ...allAssets })),
      holdings(INVESTMENT, allAssetsName, allAssets),
      lines(INVESTMENT, allAssetsName, allAssets),
    ],
  },
  {
    path: "/transactions",
    page: pages.TransactionsPage,
    asks: () => [list(["bank transactions", {}, "ALL", []], (page) => entriesApi.list(page))],
  },
  {
    path: "/analysis",
    page: pages.AnalysisPage,
    asks: () => [
      one(["diversity", {}], () => portfolioApi.diversity({})),
      list(["diversity-companies", EVERY_STOCK], (page) => portfolioApi.diversityCompanies({ ...EVERY_STOCK, ...page }), 10),
    ],
  },
  {
    path: "/family",
    page: pages.FamilyPage,
    asks: () => [one(["family"], familyApi.get, { then: ({ family }: FamilyState) => (family ? together : alone) })],
  },
  { path: "/rules", page: pages.RulesPage, asks: () => [one(["categories"], categoriesApi.list)] },
  { path: "/statements", page: pages.StatementsPage, asks: () => [list(["statements"], statementsApi.list)] },
  {
    path: "/activity",
    page: pages.ActivityPage,
    asks: () => [list(["activity", "ALL"], (page) => activityApi.list(page))],
  },
  { path: "/account", page: pages.AccountPage },
  // Below here only when a link to it is pointed at. Nothing that the server may have to fetch from somebody else first
  {
    path: "/assets/kinds/:id",
    page: pages.AssetKindPage,
    asks: (id) => [
      one(["asset-types"], assetsApi.types, { staleTime: Infinity }),
      one(["asset-overview", { kind: [id] }], () => assetsApi.overview({ kind: [id] })),
      timeline(INVESTMENT, id, { kind: [id] }),
      lines(INVESTMENT, id, { kind: [id] }),
      list(["asset-rows", id], (page) => assetsApi.list({ kind: [id], ...page })),
    ],
  },
  { path: "/accounts/:id", page: pages.MoneyAccountPage, asks: (id) => [one(["account", id], () => accountsApi.get(id))] },
  { path: "/goals/:id", page: pages.GoalPage, asks: (id) => [one(["goals", "one", id], () => goalsApi.get(id))] },
  { path: "/sips/:id", page: pages.SipPage, asks: (id) => [one(["sip", id], () => sipsApi.get(id))] },
  { path: "/assets/:id", page: pages.AssetPage, asks: (id) => [one(["asset", id], () => assetsApi.get(id))] },
  { path: "/funds/:id", page: pages.FundPage, asks: (id) => [one(["fund", id], () => portfolioApi.fund(id))] },
  { path: "/stocks/:id", page: pages.StockPage, asks: (id) => [one(["stock", id], () => stocksApi.holding(id))] },
  { path: "/statements/:id", page: pages.StatementPage },
  { path: "/search", page: pages.SearchPage },
];
const MENU = PLACES.filter(({ path }) => !path.includes(":") && path !== "/search");

/** Long enough to tell a mouse that stops on a link from one that passes over it. */
const STOPS = 60;
const BREATH = 150;
const FIRST_WAIT = 1500;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Somebody who pays for every megabyte gets only what they open. */
const savesData = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** The page a link leads to, unless its address already says what it is narrowed down to. */
export function placeOf(path: string): { place: Place; id: string } | null {
  if (path.includes("?")) return null;
  for (const place of PLACES) {
    const match = matchPath(place.path, path);
    if (match) return { place, id: match.params.id ?? "" };
  }
  return null;
}

/** All at once: somebody is about to open it. What fails here is asked again, and said, by the page. */
export function getReady(queries: QueryClient, path: string) {
  const found = placeOf(path);
  if (!found) return;
  found.place.page.load().catch(() => undefined);
  const ask = ({ then, ...query }: Ask) =>
    queries
      .fetchQuery(query)
      .then((answer) => then?.(answer).forEach(ask))
      .catch(() => undefined);
  found.place.asks?.(found.id).forEach(ask);
}

/** One thing at a time and only while nothing else is loading, so it never slows down what the user does. */
async function getMenuReady(queries: QueryClient, signal: AbortSignal) {
  const isFree = async () => {
    while (!signal.aborted && (document.hidden || queries.isFetching() > 0 || queries.isMutating() > 0)) await wait(BREATH);
    return !signal.aborted;
  };
  await wait(FIRST_WAIT);
  for (const { page } of MENU) {
    if (!(await isFree())) return;
    await page.load().catch(() => undefined);
  }
  const waiting = MENU.flatMap(({ asks }) => asks?.("") ?? []);
  for (let ask = waiting.shift(); ask; ask = waiting.shift()) {
    if (!(await isFree())) return;
    const { then, ...query } = ask;
    try {
      const answer = await queries.fetchQuery(query);
      if (then) waiting.unshift(...then(answer));
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 0 || error.status === 429 || error.status >= 500) return; // this can wait
    }
  }
}

/** For the frame around all pages. */
export function useAhead() {
  const queries = useQueryClient();
  const home = useHref("/").replace(/\/$/, "");
  useEffect(() => {
    if (savesData()) return;
    const leaving = new AbortController();
    const { signal } = leaving;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = (event: Event) => {
      clearTimeout(timer);
      const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.origin !== location.origin || !link.pathname.startsWith(home)) return;
      const path = (link.pathname.slice(home.length) || "/") + link.search;
      if (event.type === "pointerover") timer = setTimeout(() => getReady(queries, path), STOPS);
      else getReady(queries, path);
    };
    for (const name of ["pointerover", "pointerdown", "focusin"]) document.addEventListener(name, look, { passive: true, signal });
    void getMenuReady(queries, signal);
    return () => {
      clearTimeout(timer);
      leaving.abort();
    };
  }, [queries, home]);
}
