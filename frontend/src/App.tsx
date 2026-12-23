import {
  ArrowLeftRight,
  CalendarSync,
  ChartCandlestick,
  ChartNoAxesCombined,
  ChartPie,
  CreditCard,
  FileText,
  LayoutDashboard,
  PiggyBank,
  ReceiptIndianRupee,
  Settings,
  Tags,
  Wallet,
} from "lucide-react";
import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { Layout, type NavItem } from "./components/Layout";
import { AccountPage } from "./pages/AccountPage";
import { AccountsPage } from "./pages/AccountsPage";
import { LinkGooglePage, LoginPage, RegisterPage } from "./pages/AuthPages";
import { AnalysisPage } from "./pages/AnalysisPage";
import { DashboardPage } from "./pages/DashboardPage";
import { AssetPage } from "./pages/AssetPage";
import { AssetsPage } from "./pages/AssetsPage";
import { MoneyAccountPage } from "./pages/MoneyAccountPage";
import { PortfolioPage } from "./pages/PortfolioPage";
import { RulesPage } from "./pages/RulesPage";
import { SearchPage } from "./pages/SearchPage";
import { SipPage } from "./pages/SipPage";
import { SipsPage } from "./pages/SipsPage";
import { SpendingPage } from "./pages/SpendingPage";
import { FundPage } from "./pages/FundPage";
import { StatementPage } from "./pages/StatementPage";
import { StatementsPage } from "./pages/StatementsPage";
import { StockPage } from "./pages/StockPage";
import { StocksPage } from "./pages/StocksPage";
import { TransactionsPage } from "./pages/TransactionsPage";
import { WealthPage } from "./pages/WealthPage";

const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, group: "Overview" },
  { to: "/wealth", label: "Wealth", icon: Wallet, group: "Overview" },
  { to: "/accounts", label: "Accounts", icon: CreditCard, group: "Money" },
  { to: "/spending", label: "Spending", icon: ReceiptIndianRupee, group: "Money" },
  { to: "/statements", label: "Statements", icon: FileText, group: "Money" },
  { to: "/rules", label: "Categories", icon: Tags, group: "Money" },
  { to: "/portfolio", label: "My portfolio", icon: ChartPie, group: "Investments" },
  { to: "/sips", label: "SIPs", icon: CalendarSync, group: "Investments" },
  { to: "/stocks", label: "Stocks and ETFs", icon: ChartCandlestick, group: "Investments" },
  { to: "/assets", label: "Other assets", icon: PiggyBank, group: "Investments" },
  { to: "/analysis", label: "Holdings analysis", icon: ChartNoAxesCombined, group: "Analysis" },
  { to: "/transactions", label: "Transactions", icon: ArrowLeftRight, group: "Records" },
  { to: "/account", label: "Settings", icon: Settings },
];

function LoggedIn() {
  const { user } = useAuth();
  return user ? <Layout items={NAV} /> : <Navigate to="/login" replace />;
}

function LoggedOut() {
  const { user } = useAuth();
  return user ? <Navigate to="/" replace /> : <Outlet />;
}

export function App() {
  const { loading } = useAuth();
  if (loading) return null;
  return (
    <Routes>
      <Route element={<LoggedOut />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>
      <Route path="/link-google" element={<LinkGooglePage />} />
      <Route element={<LoggedIn />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/wealth" element={<WealthPage />} />
        <Route path="/investments" element={<Navigate to="/portfolio" replace />} />
        <Route path="/accounts" element={<AccountsPage />} />
        <Route path="/accounts/:id" element={<MoneyAccountPage />} />
        <Route path="/spending" element={<SpendingPage />} />
        <Route path="/statements" element={<StatementsPage />} />
        <Route path="/statements/:id" element={<StatementPage />} />
        <Route path="/rules" element={<RulesPage />} />
        <Route path="/portfolio" element={<PortfolioPage />} />
        <Route path="/analysis" element={<AnalysisPage />} />
        <Route path="/transactions" element={<TransactionsPage />} />
        <Route path="/sips" element={<SipsPage />} />
        <Route path="/sips/:id" element={<SipPage />} />
        <Route path="/stocks" element={<StocksPage />} />
        <Route path="/stocks/:symbol" element={<StockPage />} />
        <Route path="/assets" element={<AssetsPage />} />
        <Route path="/assets/:id" element={<AssetPage />} />
        <Route path="/funds/:scheme" element={<FundPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
