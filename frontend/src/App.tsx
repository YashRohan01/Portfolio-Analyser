import {
  ArrowLeftRight,
  BriefcaseBusiness,
  ChartCandlestick,
  ChartNoAxesCombined,
  ChartPie,
  Coins,
  CreditCard,
  FileText,
  History,
  House,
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
import { type Entry, Layout, type NavPage, type Section } from "./components/Layout";
import { useAhead } from "./lib/ahead";
import { kindLink } from "./lib/assets";
import { useOwnedKinds } from "./lib/ownedKinds";
import { ChooseUsernamePage, ConfirmEmailPage, LinkGooglePage, LoginPage, RegisterPage } from "./pages/AuthPages";
import { InvitePage } from "./pages/InvitePage";
import {
  AccountPage,
  AccountsPage,
  ActivityPage,
  AnalysisPage,
  AssetKindPage,
  AssetPage,
  AssetsPage,
  DashboardPage,
  FamilyPage,
  FundPage,
  FundsPage,
  GoalPage,
  GoalsPage,
  MoneyAccountPage,
  PortfolioPage,
  RecurringPage,
  RulesPage,
  SearchPage,
  SipPage,
  SpendingPage,
  StatementPage,
  StatementsPage,
  StockPage,
  StocksPage,
  TransactionsPage,
  WealthPage,
} from "./pages/lazy";

/** A page without others beside it. */
const only = (page: NavPage): Entry => ({ label: page.label, icon: page.icon, pages: [page] });

const NAV: Section[] = [
  {
    label: "Overview",
    icon: LayoutDashboard,
    entries: [
      only({ to: "/", label: "Dashboard", icon: House, bar: 1, short: "Home" }),
      only({ to: "/wealth", label: "Wealth", icon: Wallet }),
      only({ to: "/goals", label: "Goals", icon: Target }),
      only({ to: "/spending", label: "Spending", icon: ReceiptIndianRupee, bar: 2 }),
    ],
  },
  {
    label: "Money",
    icon: CreditCard,
    entries: [
      {
        label: "Money",
        icon: CreditCard,
        pages: [
          { to: "/accounts", label: "Accounts", icon: CreditCard },
          { to: "/recurring", label: "Recurring", icon: Repeat },
          { to: "/statements", label: "Statements", short: "Imports", icon: FileText },
          { to: "/rules", label: "Categories", icon: Tags },
        ],
      },
    ],
  },
  {
    label: "Investments",
    icon: ChartPie,
    entries: [
      {
        label: "My portfolio",
        icon: BriefcaseBusiness,
        pages: [
          { to: "/portfolio", label: "My portfolio", icon: BriefcaseBusiness, bar: 3, short: "Portfolio", also: "/sips" },
          { to: "/funds", label: "Mutual funds", short: "Funds", icon: Coins },
          { to: "/stocks", label: "Stocks and ETFs", short: "Stocks", icon: ChartCandlestick },
          { to: "/assets", label: "Other assets", short: "Assets", icon: PiggyBank },
        ],
      },
      only({ to: "/family", label: "Family portfolio", icon: Users }),
    ],
  },
  {
    label: "Holdings analysis",
    icon: ChartNoAxesCombined,
    entries: [only({ to: "/analysis", label: "Holdings analysis", icon: ChartNoAxesCombined })],
  },
  {
    label: "Transactions",
    icon: ArrowLeftRight,
    entries: [
      {
        label: "Transactions",
        icon: ArrowLeftRight,
        pages: [
          { to: "/transactions", label: "Transactions", icon: ArrowLeftRight },
          { to: "/activity", label: "Activity", icon: History },
        ],
      },
    ],
  },
  { label: "Settings", icon: Settings, entries: [only({ to: "/account", label: "Settings", icon: Settings })], last: true },
];

/** The types of other assets the user has are tabs of that page. */
function Frame() {
  const { kinds, waiting } = useOwnedKinds();
  useAhead();
  const inside = kinds.map(({ key, name }) => ({ to: kindLink(key), label: name, waiting }));
  const sections = NAV.map((section) => ({
    ...section,
    entries: section.entries.map((entry) => ({
      ...entry,
      pages: entry.pages.map((page) => (page.to === "/assets" ? { ...page, inside } : page)),
    })),
  }));
  return <Layout sections={sections} />;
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
        <Route path="/sips" element={<Navigate to="/portfolio?tab=sips" replace />} />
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
