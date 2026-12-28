import { ArrowLeft, Check, LogOut, PanelLeft, type LucideIcon } from "lucide-react";
import { type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Backdrop } from "./Backdrop";
import { Ghost, Unknown } from "./Skeleton";
import { useCameFrom, useScrollMemory } from "../lib/place";
import { useSpring } from "../lib/spring";
import { Logo, type LogoProps } from "./Logo";
import { PhoneBar } from "./PhoneBar";
import { Search } from "./Search";
import { PageTabs } from "./Segments";
import { useAuth } from "../auth/AuthContext";

export type NavPage = {
  to: string;
  /** On its tab, if its section has several. */ label: string;
  icon: LucideIcon;
  /** Its place in the bar at the bottom of a phone, which has room for three pages. */ bar?: number;
  /** A shorter name for that bar. */ short?: string;
  /** Where pages live that belong to this one, but have another address. */ also?: string;
  /** Pages below this one, in a second row of tabs. Those that are `waiting` are on their way. */
  inside?: { to: string; label: string; waiting?: boolean }[];
};

/** One entry of the menu. It opens its first page, and the others are tabs above that. */
export type Section = {
  label: string;
  icon: LucideIcon;
  pages: NavPage[];
  /** At the bottom of the menu. */ last?: boolean;
};

const isIn = ({ to, also }: NavPage, pathname: string) =>
  pathname === to || (to !== "/" && pathname.startsWith(`${to}/`)) || (!!also && pathname.startsWith(`${also}/`));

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

/** The other pages of the section that is open. A page further down, such as that of one fund, has a way back instead. */
function Tabs({ sections }: { sections: Section[] }) {
  const { pathname } = useLocation();
  const isOpen = ({ to, inside = [] }: NavPage) => to === pathname || inside.some((page) => page.to === pathname);
  const section = sections.find(({ pages }) => pages.some(isOpen));
  const open = section?.pages.find(isOpen);
  if (!section || !open || section.pages.length < 2) return null;
  const { inside = [] } = open;
  return (
    <div className="page-tabs">
      <PageTabs
        key={section.label}
        label={section.label}
        value={open.to}
        options={section.pages.map(({ to, label }) => ({ value: to, label }))}
      />
      {inside.length > 0 && (
        <PageTabs
          label={open.label}
          value={pathname}
          options={[
            { value: open.to, label: "All" },
            ...inside.map(({ to, label, waiting = false }) => ({ value: to, label: <Unknown waiting={waiting}>{label}</Unknown> })),
          ]}
        />
      )}
    </div>
  );
}

export function Layout({ sections }: { sections: Section[] }) {
  const { folded, toggle, leave } = useFolded();
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const names = [user?.first_name, user?.last_name].filter(Boolean) as string[];
  const initials = (names.length ? names.map((name) => name[0]).join("") : (user?.email[0] ?? "")).toUpperCase();
  const links = (last: boolean) =>
    sections
      .filter((section) => !!section.last === last)
      .map(({ label, icon: Icon, pages }) => {
        const here = pages.some((page) => isIn(page, pathname));
        return (
          <Link
            key={label}
            to={pages[0].to}
            className={here ? "side-link active" : "side-link"}
            aria-current={pathname === pages[0].to ? "page" : here || undefined}
            title={folded ? label : undefined}
            onClick={leave}
          >
            <Icon size={18} aria-hidden />
            <span className="side-text">
              {label}
              {pages.length > 1 && <span className="side-in">{pages.map((page) => page.label).join(", ")}</span>}
            </span>
            <Check size={16} className="side-check" aria-hidden />
          </Link>
        );
      });
  const quick = sections
    .flatMap(({ pages }) => pages)
    .filter((page) => page.bar)
    .sort((a, b) => a.bar! - b.bar!);
  const logOut = (
    <button type="button" className="side-link" title={folded ? "Log out" : undefined} onClick={logout}>
      <LogOut size={18} aria-hidden />
      <span className="side-text">Log out</span>
    </button>
  );
  useScrollMemory();
  useSpring(main);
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
        <nav aria-label="Main">{links(false)}</nav>
        <div className="holder">
          {links(true)}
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
      <main ref={main} id="main" className="page" onPointerDown={leave}>
        <Tabs sections={sections} />
        {/* The page before stays until the file of the next one is there */}
        <Suspense fallback={null}>
          <Outlet />
        </Suspense>
      </main>
      <PhoneBar
        items={quick}
        menu={
          <>
            {links(false)}
            {links(true)}
            {logOut}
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
