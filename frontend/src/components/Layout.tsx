import { ChartNoAxesColumn, ChevronRight, LogOut, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { Search } from "./Search";
import { useAuth } from "../auth/AuthContext";

export type NavItem = { to: string; label: string; icon: LucideIcon; /** The heading it is listed under. */ group?: string };

export function Brand() {
  return (
    <p className="brand">
      <span className="brand-mark">
        <ChartNoAxesColumn size={18} aria-hidden />
      </span>
      Portfolio Analyser
    </p>
  );
}

export function Layout({ items }: { items: NavItem[] }) {
  const { user, logout } = useAuth();
  const names = [user?.first_name, user?.last_name].filter(Boolean) as string[];
  const initials = (names.length ? names.map((name) => name[0]).join("") : (user?.email[0] ?? "")).toUpperCase();
  const groups = [...new Set(items.map((item) => item.group))];
  return (
    <div className="shell">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="side">
        <Brand />
        <nav aria-label="Main">
          {groups.map((group) => (
            <div key={group ?? ""} className="side-group" role={group && "group"} aria-label={group}>
              {group && (
                <p className="side-head" aria-hidden>
                  {group}
                </p>
              )}
              {items
                .filter((item) => item.group === group)
                .map(({ to, label, icon: Icon }) => (
                  <NavLink key={to} to={to} end={to === "/"} className="side-link">
                    <Icon size={18} aria-hidden />
                    {label}
                  </NavLink>
                ))}
            </div>
          ))}
        </nav>
        <div className="holder">
          <div className="person">
            <span className="avatar" aria-hidden>
              {initials}
            </span>
            <div>
              <p>{names.join(" ") || "Your account"}</p>
              <p>{user?.email}</p>
            </div>
          </div>
          <button type="button" className="side-link" onClick={logout}>
            <LogOut size={18} aria-hidden />
            Log out
          </button>
        </div>
      </aside>
      <main id="main" className="page">
        <Outlet />
      </main>
    </div>
  );
}

type PageProps = {
  title: string;
  /** The page this one belongs to. */
  parent?: { to: string; label: string };
  actions?: ReactNode;
  children: ReactNode;
};

/** The bar at the top with the title and main actions, then the page itself. */
export function Page({ title, parent, actions, children }: PageProps) {
  return (
    <>
      <header className="topbar">
        <div className="topbar-title">
          {parent && (
            <nav className="crumbs" aria-label="Breadcrumb">
              <Link to={parent.to}>{parent.label}</Link>
              <ChevronRight size={12} aria-hidden />
            </nav>
          )}
          <h1>{title}</h1>
        </div>
        {actions && <div className="actions">{actions}</div>}
        <Search />
      </header>
      <div className="page-body">{children}</div>
    </>
  );
}
