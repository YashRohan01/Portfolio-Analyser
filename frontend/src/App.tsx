import {
  ArrowLeftRight,
  CalendarSync,
  ChartCandlestick,
  ChartNoAxesCombined,
  ChartPie,
  Coins,
  CreditCard,
  FileText,
  History,
  LayoutDashboard,
  PiggyBank,
  ReceiptIndianRupee,
  Repeat,
  Settings,
  Tags,
  Target,
  Users,
  Wallet,
} from "lucide-react";
import { Navigate, Route, Routes, useHref, useLocation } from "react-router-dom";
import { GoHome } from "./auth/UserPages";
import { rememberPlace } from "./auth/addresses";
import { useAuth } from "./auth/AuthContext";
import { Layout, type NavItem } from "./components/Layout";
import { kindLink } from "./lib/assets";
import { useOwnedKinds } from "./lib/ownedKinds";
import { AccountPage } from "./pages/AccountPage";
import { AccountsPage } from "./pages/AccountsPage";
import { ChooseUsernamePage, ConfirmEmailPage, LinkGooglePage, LoginPage, RegisterPage } from "./pages/AuthPages";
import { ActivityPage } from "./pages/ActivityPage";
import { AnalysisPage } from "./pages/AnalysisPage";
import { DashboardPage } from "./pages/DashboardPage";
import { AssetPage } from "./pages/AssetPage";
import { AssetKindPage } from "./pages/AssetKindPage";
import { AssetsPage } from "./pages/AssetsPage";
import { GoalPage } from "./pages/GoalPage";
import { GoalsPage } from "./pages/GoalsPage";
import { InvitePage } from "./pages/InvitePage";
import { MoneyAccountPage } from "./pages/MoneyAccountPage";
import { PortfolioPage } from "./pages/PortfolioPage";
import { RecurringPage } from "./pages/RecurringPage";
import { RulesPage } from "./pages/RulesPage";
import { SearchPage } from "./pages/SearchPage";
import { SipPage } from "./pages/SipPage";
import { SipsPage } from "./pages/SipsPage";
import { SpendingPage } from "./pages/SpendingPage";
import { FamilyPage } from "./pages/FamilyPage";
import { FundPage } from "./pages/FundPage";
import { FundsPage } from "./pages/FundsPage";
import { StatementPage } from "./pages/StatementPage";
import { StatementsPage } from "./pages/StatementsPage";
import { StockPage } from "./pages/StockPage";
import { StocksPage } from "./pages/StocksPage";
import { TransactionsPage } from "./pages/TransactionsPage";
import { WealthPage } from "./pages/WealthPage";

const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, group: "Overview", bar: 1, short: "Home" },
  { to: "/wealth", label: "Wealth", icon: Wallet, group: "Overview" },
  { to: "/goals", label: "Goals", icon: Target, group: "Overview" },
  { to: "/accounts", label: "Accounts", icon: CreditCard, group: "Money" },
  { to: "/spending", label: "Spending", icon: ReceiptIndianRupee, group: "Money", bar: 2 },
  { to: "/recurring", label: "Recurring payments", icon: Repeat, group: "Money" },
  { to: "/statements", label: "Statements", icon: FileText, group: "Money" },
  { to: "/rules", label: "Categories", icon: Tags, group: "Money" },
  { to: "/portfolio", label: "My portfolio", icon: ChartPie, group: "Investments", bar: 3, short: "Portfolio" },
  { to: "/family", label: "Family portfolio", icon: Users, group: "Investments" },
  { to: "/sips", label: "SIPs", icon: CalendarSync, group: "Investments" },
  { to: "/funds", label: "Mutual funds", icon: Coins, group: "Investments" },
  { to: "/stocks", label: "Stocks and ETFs", icon: ChartCandlestick, group: "Investments" },
  { to: "/assets", label: "Other assets", icon: PiggyBank, group: "Investments" },
  { to: "/analysis", label: "Holdings analysis", icon: ChartNoAxesCombined, group: "Analysis" },
  { to: "/transactions", label: "Transactions", icon: ArrowLeftRight, group: "Records" },
  { to: "/activity", label: "Activity", icon: History, group: "Records" },
  { to: "/account", label: "Settings", icon: Settings },
];

/** The menu lists the types of other assets the user has. */
function Frame() {
  const { kinds, waiting } = useOwnedKinds();
  const inside = kinds.map(({ key, name }) => ({ to: kindLink(key), label: name, waiting }));
  return <Layout items={NAV.map((item) => (item.to === "/assets" ? { ...item, inside } : item))} />;
}

function LoggedIn() {
  const { user } = useAuth();
  const { pathname, search } = useLocation();
  if (user) return <Frame />;
  if (pathname !== "/") rememberPlace(pathname + search);
  return <Navigate to="/login" replace />;
}

export function App() {
  const { user } = useAuth();
  const isHome = useHref("/") !== "/"; // under the username
  if (user && !user.username) return <ChooseUsernamePage />;
  if (user && !isHome)
    return (
      <Routes>
        <Route path="/link-google" element={<LinkGooglePage />} />
        <Route path="/invites" element={<InvitePage />} />
        <Route path="/confirm-email" element={<ConfirmEmailPage />} />
        <Route path="*" element={<GoHome />} />
      </Routes>
    );
  return (
    <Routes>
      {!user && <Route path="/login" element={<LoginPage />} />}
      {!user && <Route path="/register" element={<RegisterPage />} />}
      {!user && <Route path="/link-google" element={<LinkGooglePage />} />}
      {!user && <Route path="/invites" element={<InvitePage />} />}
      {!user && <Route path="/confirm-email" element={<ConfirmEmailPage />} />}
      <Route element={<LoggedIn />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/wealth" element={<WealthPage />} />
        <Route path="/investments" element={<Navigate to="/portfolio" replace />} />
        <Route path="/goals" element={<GoalsPage />} />
        <Route path="/goals/:id" element={<GoalPage />} />
        <Route path="/accounts" element={<AccountsPage />} />
        <Route path="/accounts/:id" element={<MoneyAccountPage />} />
        <Route path="/spending" element={<SpendingPage />} />
        <Route path="/recurring" element={<RecurringPage />} />
        <Route path="/statements" element={<StatementsPage />} />
        <Route path="/statements/:id" element={<StatementPage />} />
        <Route path="/rules" element={<RulesPage />} />
        <Route path="/portfolio" element={<PortfolioPage />} />
        <Route path="/family" element={<FamilyPage />} />
        <Route path="/analysis" element={<AnalysisPage />} />
        <Route path="/transactions" element={<TransactionsPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/sips" element={<SipsPage />} />
        <Route path="/sips/:id" element={<SipPage />} />
        <Route path="/stocks" element={<StocksPage />} />
        <Route path="/stocks/:symbol" element={<StockPage />} />
        <Route path="/assets" element={<AssetsPage />} />
        <Route path="/assets/kinds/:kind" element={<AssetKindPage />} />
        <Route path="/assets/:id" element={<AssetPage />} />
        <Route path="/funds" element={<FundsPage />} />
        <Route path="/funds/:scheme" element={<FundPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
