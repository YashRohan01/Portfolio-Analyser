import { ArrowLeft, Check, ChevronDown, LogOut, PanelLeft, type LucideIcon } from "lucide-react";
import { type ReactNode, Suspense, useEffect, useId, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Backdrop } from "./Backdrop";
import { Ghost, Unknown } from "./Skeleton";
import { useCameFrom, useScrollMemory } from "../lib/place";
import { Logo, type LogoProps } from "./Logo";
import { PhoneBar } from "./PhoneBar";
import { Search } from "./Search";
import { useAuth } from "../auth/AuthContext";

export type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  /** The heading it is listed under. Without one it sits at the bottom. */ group?: string;
  /** Its place in the bar at the bottom of a phone, which has room for three pages. */ bar?: number;
  /** A shorter name for that bar. */ short?: string;
  /** Where pages live that belong to this one, but have another address. */ also?: string;
  /** Pages below this one, which open from it. Those that are `waiting` are on their way. */
  inside?: { to: string; label: string; waiting?: boolean }[];
};

export function Brand() {
  return (
    <p className="brand">
      <svg className="brand-mark" viewBox="0 0 512 512" aria-hidden>
        <rect x="8" y="8" width="496" height="496" rx="108" fill="var(--raised)" stroke="var(--line)" strokeWidth="16" />
        <g fill="var(--primary)">
          <rect x="132" y="272" width="56" height="128" rx="28" />
          <rect x="228" y="192" width="56" height="208" rx="28" />
          <rect x="324" y="112" width="56" height="288" rx="28" />
        </g>
      </svg>
      <span className="brand-name">Kosh</span>
    </p>
  );
}

const KEY = "menu-folded";
/** A tablet or a small window: the menu starts folded and opens over the page. */
const NARROW = "(max-width: 64rem), (horizontal-viewport-segments: 2)";
const isNarrow = () => matchMedia(NARROW).matches;
const wasFolded = () => isNarrow() || localStorage.getItem(KEY) === "yes";

/** Folded to icons or open. The choice is remembered on a wide screen. */
function useFolded() {
  const [folded, setFolded] = useState(wasFolded);
  useEffect(() => {
    // Turned round, unfolded or made wider
    const screen = matchMedia(NARROW);
    const change = () => setFolded(wasFolded());
    screen.addEventListener?.("change", change);
    return () => screen.removeEventListener?.("change", change);
  }, []);
  return {
    folded,
    toggle: () => {
      if (!isNarrow()) localStorage.setItem(KEY, folded ? "no" : "yes");
      setFolded(!folded);
    },
    leave: () => isNarrow() && setFolded(true),
  };
}

type NestProps = { item: NavItem; folded: boolean; leave: () => void };

/** A page of the menu with others below it, behind an arrow. They open by themselves when the page is opened. */
function Nest({ item: { to, label, icon: Icon, inside = [] }, folded, leave }: NestProps) {
  const { pathname } = useLocation();
  const id = useId();
  const key = `menu-open ${to}`;
  const [own, setOwn] = useState(() => localStorage.getItem(key));
  const isHere = pathname === to || pathname.startsWith(`${to}/`);
  const open = own ? own === "yes" : isHere;
  const change = (next: boolean) => {
    setOwn(next ? "yes" : "no");
    localStorage.setItem(key, next ? "yes" : "no");
  };
  const link = (
    <NavLink
      to={to}
      end={inside.some((page) => page.to === pathname)} // then that one is marked, not both
      className="side-link"
      title={folded ? label : undefined}
      onClick={() => {
        change(true);
        leave();
      }}
    >
      <Icon size={18} aria-hidden />
      <span className="side-text">{label}</span>
      <Check size={16} className="side-check" aria-hidden />
    </NavLink>
  );
  const root = useRef<HTMLDivElement>(null);
  // In a long menu the open page may be further down
  const waiting = inside[0]?.waiting;
  useEffect(() => {
    root.current?.querySelector(".nest-list .active")?.scrollIntoView?.({ block: "nearest" });
  }, [pathname, waiting]);
  if (!inside.length) return link;
  return (
    <div ref={root}>
      <div className="nest-head">
        {link}
        <button
          type="button"
          className="icon-button nest-toggle"
          aria-label={`${open ? "Hide" : "Show"} what is in ${label}`}
          aria-expanded={open}
          aria-controls={open ? id : undefined}
          onClick={() => change(!open)}
        >
          <ChevronDown size={16} aria-hidden />
        </button>
      </div>
      {open && (
        <ul id={id} className="nest-list">
          {inside.map((page) => (
            <li key={page.to}>
              {page.waiting ? (
                <span className="side-link">
                  <Unknown waiting>{page.label}</Unknown>
                </span>
              ) : (
                <NavLink to={page.to} className="side-link" onClick={leave}>
                  <span className="side-text">{page.label}</span>
                  <Check size={16} className="side-check" aria-hidden />
                </NavLink>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Layout({ items }: { items: NavItem[] }) {
  const { folded, toggle, leave } = useFolded();
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const names = [user?.first_name, user?.last_name].filter(Boolean) as string[];
  const initials = (names.length ? names.map((name) => name[0]).join("") : (user?.email[0] ?? "")).toUpperCase();
  const groups = [...new Set(items.flatMap((item) => item.group ?? []))];
  const links = (group?: string) =>
    items
      .filter((item) => item.group === group)
      .map((item) => {
        const { to, label, icon: Icon, inside, also } = item;
        if (inside) return <Nest key={to} item={item} folded={folded} leave={leave} />;
        return (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            className={also && pathname.startsWith(`${also}/`) ? "side-link active" : "side-link"}
            title={folded ? label : undefined}
            onClick={leave}
          >
            <Icon size={18} aria-hidden />
            <span className="side-text">{label}</span>
            <Check size={16} className="side-check" aria-hidden />
          </NavLink>
        );
      });
  const quick = items.filter((item) => item.bar).sort((a, b) => a.bar! - b.bar!);
  const pages = groups.map((group) => (
    <div key={group} className="side-group" role="group" aria-label={group}>
      <p className="side-group-name" aria-hidden>
        {group}
      </p>
      {links(group)}
    </div>
  ));
  const logOut = (
    <button type="button" className="side-link" title={folded ? "Log out" : undefined} onClick={logout}>
      <LogOut size={18} aria-hidden />
      <span className="side-text">Log out</span>
    </button>
  );
  useScrollMemory();
  return (
    <div className={folded ? "shell folded" : "shell"}>
      <Backdrop />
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
        <nav aria-label="Main">{pages}</nav>
        <div className="holder">
          {links()}
          <div className="person">
            <span className="avatar" aria-hidden>
              {initials}
            </span>
            <div className="side-text">
              <p>{names.join(" ") || "Your account"}</p>
              <p>{user?.email}</p>
            </div>
          </div>
          {logOut}
        </div>
      </aside>
      <main id="main" className="page" onPointerDown={leave}>
        {/* The page before stays until the file of the next one is there */}
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </main>
      <PhoneBar
        items={quick}
        menu={
          <>
            {pages}
            <div className="side-group">
              {links()}
              {logOut}
            </div>
          </>
        }
      />
    </div>
  );
}

type PageProps = {
  title: string;
  /** Whose page it is, for the logo beside the title. */
  logo?: LogoProps;
  /** One line on what the page is for. */
  lead?: ReactNode;
  /** The page this one belongs to. */
  parent?: { to: string; label: string };
  actions?: ReactNode;
  /** What the page is called while its own title, lead and actions are still an outline. */
  waiting?: string | false;
  children: ReactNode;
};

/** The title and main actions at the top, then the page itself. */
export function Page({ title, logo, lead, parent, actions, waiting, children }: PageProps) {
  const navigate = useNavigate();
  const cameFrom = useCameFrom();
  const name = (
    <>
      {logo ? (
        <span className="title-with-logo">
          <Logo {...logo} />
          <h1>{title}</h1>
        </span>
      ) : (
        <h1>{title}</h1>
      )}
      {lead && <p className="hint">{lead}</p>}
    </>
  );
  return (
    <>
      <header className="topbar">
        <div className="topbar-title">
          {parent && (
            <p className="crumbs">
              <Link
                to={parent.to}
                onClick={(event) => {
                  if (!cameFrom(parent.to) || event.metaKey || event.ctrlKey) return;
                  event.preventDefault();
                  navigate(-1); // to the same place on that page
                }}
              >
                <ArrowLeft size={16} aria-hidden />
                Back to {parent.label}
              </Link>
            </p>
          )}
          {waiting && <h1 className="visually-hidden">{waiting}</h1>}
          {waiting ? <Ghost>{name}</Ghost> : name}
        </div>
        <Search />
        {actions && <div className="actions">{waiting ? <Ghost>{actions}</Ghost> : actions}</div>}
      </header>
      <div className="page-body">{children}</div>
    </>
  );
}
