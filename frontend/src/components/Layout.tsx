import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Button } from "./ui";

export type NavItem = { to: string; label: string };

export function Layout({ items }: { items: NavItem[] }) {
  const { user, logout } = useAuth();
  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="cover">
        <p className="brand">Portfolio Analyser</p>
        <nav aria-label="Main">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.to === "/"}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="holder">
          <p>{[user?.first_name, user?.last_name].filter(Boolean).join(" ") || user?.email}</p>
          <Button kind="quiet" onClick={logout}>
            Log out
          </Button>
        </div>
      </aside>
      <main id="main" className="page">
        <Outlet />
      </main>
    </div>
  );
}
