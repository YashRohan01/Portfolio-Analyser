import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import { useAuth } from "./auth/AuthContext";
import { Layout, type NavItem } from "./components/Layout";
import { AccountPage } from "./pages/AccountPage";
import { LinkGooglePage, LoginPage, RegisterPage } from "./pages/AuthPages";
import { FundsPage } from "./pages/FundsPage";

const NAV: NavItem[] = [
  { to: "/", label: "Find a fund" },
  { to: "/account", label: "Account" },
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
        <Route path="/" element={<FundsPage />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
