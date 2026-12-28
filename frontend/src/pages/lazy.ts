/**
 * The pages of a signed-in user. Each one is a file of its own that the browser loads when it is needed, so the first
 * visit doesn't wait for all of them. `lib/ahead.ts` loads them before they are opened.
 */
import { type ComponentType, lazy } from "react";
import { NotLoaded } from "../components/NotLoaded";

type Loaded = { default: ComponentType };

let isLeaving = false;
addEventListener("beforeunload", () => (isLeaving = true));

/**
 * When a page can't be loaded, most often a newer version was put online and the files of this one are gone. Loading
 * everything again gets the new one. If that doesn't help, the page says so. Nothing happens while the user is leaving,
 * which stops what is loading too.
 */
async function orReload(load: () => Promise<Loaded>): Promise<Loaded> {
  try {
    return await load();
  } catch {
    if (isLeaving) return new Promise(() => {});
    if (Date.now() - Number(sessionStorage.getItem("reloaded-at")) < 60_000) return { default: NotLoaded };
    sessionStorage.setItem("reloaded-at", String(Date.now()));
    location.reload();
    return new Promise(() => {});
  }
}

const page = (load: () => Promise<Loaded>) => Object.assign(lazy(() => orReload(load)), { load });

export const AccountPage = page(() => import("./AccountPage").then((file) => ({ default: file.AccountPage })));
export const AccountsPage = page(() => import("./AccountsPage").then((file) => ({ default: file.AccountsPage })));
export const ActivityPage = page(() => import("./ActivityPage").then((file) => ({ default: file.ActivityPage })));
export const AnalysisPage = page(() => import("./AnalysisPage").then((file) => ({ default: file.AnalysisPage })));
export const AssetKindPage = page(() => import("./AssetKindPage").then((file) => ({ default: file.AssetKindPage })));
export const AssetPage = page(() => import("./AssetPage").then((file) => ({ default: file.AssetPage })));
export const AssetsPage = page(() => import("./AssetsPage").then((file) => ({ default: file.AssetsPage })));
export const DashboardPage = page(() => import("./DashboardPage").then((file) => ({ default: file.DashboardPage })));
export const FamilyPage = page(() => import("./FamilyPage").then((file) => ({ default: file.FamilyPage })));
export const FundPage = page(() => import("./FundPage").then((file) => ({ default: file.FundPage })));
export const FundsPage = page(() => import("./FundsPage").then((file) => ({ default: file.FundsPage })));
export const GoalPage = page(() => import("./GoalPage").then((file) => ({ default: file.GoalPage })));
export const GoalsPage = page(() => import("./GoalsPage").then((file) => ({ default: file.GoalsPage })));
export const MoneyAccountPage = page(() => import("./MoneyAccountPage").then((file) => ({ default: file.MoneyAccountPage })));
export const PortfolioPage = page(() => import("./PortfolioPage").then((file) => ({ default: file.PortfolioPage })));
export const RecurringPage = page(() => import("./RecurringPage").then((file) => ({ default: file.RecurringPage })));
export const RulesPage = page(() => import("./RulesPage").then((file) => ({ default: file.RulesPage })));
export const SearchPage = page(() => import("./SearchPage").then((file) => ({ default: file.SearchPage })));
export const SipPage = page(() => import("./SipPage").then((file) => ({ default: file.SipPage })));
export const SpendingPage = page(() => import("./SpendingPage").then((file) => ({ default: file.SpendingPage })));
export const StatementPage = page(() => import("./StatementPage").then((file) => ({ default: file.StatementPage })));
export const StatementsPage = page(() => import("./StatementsPage").then((file) => ({ default: file.StatementsPage })));
export const StockPage = page(() => import("./StockPage").then((file) => ({ default: file.StockPage })));
export const StocksPage = page(() => import("./StocksPage").then((file) => ({ default: file.StocksPage })));
export const TransactionsPage = page(() => import("./TransactionsPage").then((file) => ({ default: file.TransactionsPage })));
export const WealthPage = page(() => import("./WealthPage").then((file) => ({ default: file.WealthPage })));
