import { Search as SearchIcon, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDebounced } from "../lib/useDebounced";
import { resultsLink, useFound } from "../lib/useFound";
import { WithLogo } from "./Logo";
import { ErrorNote } from "./ui";

const FEW = 5;

/** A search button that opens out into a box. It finds what you hold, any fund, and any stock or ETF. */
export function Search() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const query = useDebounced(text.trim());
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const isSearching = open && query.length > 1;
  const { groups, searching, error } = useFound(query, FEW, isSearching);

  useEffect(() => {
    if (!open) return;
    input.current?.focus({ preventScroll: true });
    const outside = (event: Event) => !root.current?.contains(event.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const close = (backToButton = false) => {
    setOpen(false);
    setText("");
    if (backToButton) button.current?.focus({ preventScroll: true });
  };

  const openUp = () => {
    // The box grows to the left from the button, so it may be as wide as the room there
    const left = root.current!.closest(".topbar")?.getBoundingClientRect().left ?? 0;
    root.current!.style.setProperty("--room", `${root.current!.getBoundingClientRect().right - left - 16}px`);
    setOpen(true);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") return close(true);
    if (event.key === "Enter" && event.target === input.current && text.trim().length > 1) {
      navigate(resultsLink(text.trim()));
      return close();
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const stops = [input.current!, ...(root.current?.querySelectorAll<HTMLElement>(".search-results a") ?? [])];
    const at = stops.indexOf(document.activeElement as HTMLElement);
    stops[(at + (event.key === "ArrowDown" ? 1 : -1) + stops.length) % stops.length].focus();
  };

  return (
    <div
      ref={root}
      className={open ? "search open" : "search"}
      role="search"
      onKeyDown={onKeyDown}
      onBlur={(event) => event.relatedTarget && !event.currentTarget.contains(event.relatedTarget) && setOpen(false)}
    >
      <button
        ref={button}
        type="button"
        className="icon-button search-button"
        aria-label="Search"
        aria-expanded={open}
        tabIndex={open ? -1 : undefined}
        onClick={openUp}
      >
        <SearchIcon size={18} aria-hidden />
      </button>
      <div className="search-box" inert={!open}>
        <SearchIcon size={18} aria-hidden />
        <input
          ref={input}
          type="text"
          aria-label="Search funds, stocks and ETFs"
          placeholder="Search funds, stocks and ETFs"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="button" className="icon-button" aria-label="Close search" onClick={() => close(true)}>
          <X size={16} aria-hidden />
        </button>
      </div>
      {isSearching && (
        <div className="search-results">
          {groups.map((group) => (
            <section key={group.name}>
              <h3>{group.name}</h3>
              {group.items.map((item) => (
                <Link key={item.to} to={item.to} onClick={() => close()}>
                  <WithLogo {...item.logo}>
                    <span className="option-title">{item.title}</span>
                    <span className="sub">{item.sub}</span>
                  </WithLogo>
                </Link>
              ))}
            </section>
          ))}
          <p className="hint" role="status">
            {searching ? "Searching…" : !groups.length && !error && "Nothing matches those words."}
          </p>
          <ErrorNote error={error} />
          {groups.length > 0 && (
            <Link className="see-all" to={resultsLink(query)} onClick={() => close()}>
              See all results
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
