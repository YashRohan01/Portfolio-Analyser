import { ChartNoAxesColumn, ChevronRight, LogOut, PanelLeft, type LucideIcon } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useCameFrom, useScrollMemory } from "../lib/place";
import { Search } from "./Search";
import { useAuth } from "../auth/AuthContext";

export type NavItem = { to: string; label: string; icon: LucideIcon; /** The heading it is listed under. */ group?: string };

export function Brand() {
  return (
    <p className="brand">
      <span className="brand-mark">
        <ChartNoAxesColumn size={18} aria-hidden />
      </span>
      <span className="brand-name">Portfolio Analyser</span>
    </p>
  );
}

const KEY = "menu-folded";
const onPhone = () => matchMedia("(max-width: 56rem)").matches;

/** Folded to icons on a wide screen, and put away completely on a phone. The choice is remembered on a wide screen. */
function useFolded() {
  const [folded, setFolded] = useState(() => onPhone() || localStorage.getItem(KEY) === "yes");
  return {
    folded,
    toggle: () => {
      if (!onPhone()) localStorage.setItem(KEY, folded ? "no" : "yes");
      setFolded(!folded);
    },
    leave: () => onPhone() && setFolded(true),
  };
}

export function Layout({ items }: { items: NavItem[] }) {
  const { folded, toggle, leave } = useFolded();
  const { user, logout } = useAuth();
  const names = [user?.first_name, user?.last_name].filter(Boolean) as string[];
  const initials = (names.length ? names.map((name) => name[0]).join("") : (user?.email[0] ?? "")).toUpperCase();
  const groups = [...new Set(items.map((item) => item.group))];
  useScrollMemory();
  return (
    <div className={folded ? "shell folded" : "shell"}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="side">
        <div className="side-head">
          <Brand />
          <button
            type="button"
            className="icon-button"
            aria-label={folded ? "Open the menu" : "Fold the menu"}
            title={folded ? "Open the menu" : "Fold the menu"}
            aria-expanded={!folded}
            onClick={toggle}
          >
            <PanelLeft size={18} aria-hidden />
          </button>
        </div>
        <nav aria-label="Main">
          {groups.map((group) => (
            <div key={group ?? ""} className="side-group" role={group && "group"} aria-label={group}>
              {group && (
                <p className="side-group-name" aria-hidden>
                  {group}
                </p>
              )}
              {items
                .filter((item) => item.group === group)
                .map(({ to, label, icon: Icon }) => (
                  <NavLink key={to} to={to} end={to === "/"} className="side-link" title={folded ? label : undefined} onClick={leave}>
                    <Icon size={18} aria-hidden />
                    <span className="side-text">{label}</span>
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
            <div className="side-text">
              <p>{names.join(" ") || "Your account"}</p>
              <p>{user?.email}</p>
            </div>
          </div>
          <button type="button" className="side-link" title={folded ? "Log out" : undefined} onClick={logout}>
            <LogOut size={18} aria-hidden />
            <span className="side-text">Log out</span>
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
  const navigate = useNavigate();
  const cameFrom = useCameFrom();
  return (
    <>
      <header className="topbar">
        <div className="topbar-title">
          {parent && (
            <nav className="crumbs" aria-label="Breadcrumb">
              <Link
                to={parent.to}
                onClick={(event) => {
                  if (!cameFrom(parent.to) || event.metaKey || event.ctrlKey) return;
                  event.preventDefault();
                  navigate(-1); // to the same place on that page
                }}
              >
                {parent.label}
              </Link>
              <ChevronRight size={12} aria-hidden />
            </nav>
          )}
          <h1>{title}</h1>
        </div>
        <Search />
        {actions && <div className="actions">{actions}</div>}
      </header>
      <div className="page-body">{children}</div>
    </>
  );
}
