import { useQuery } from "@tanstack/react-query";
import { Search as SearchIcon, X } from "lucide-react";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { fundsApi } from "../api/funds";
import { portfolioApi } from "../api/portfolio";
import { ASSET_NAMES, holdingLink } from "../lib/assets";
import { useDebounced } from "../lib/useDebounced";

type Found = { key: string; to: string; title: string; sub: string };

/** A search button that opens out into a box. It finds what you hold first, then any fund. */
export function Search() {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const query = useDebounced(text.trim());
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const isSearching = open && query.length > 1;
  const holdings = useQuery({ queryKey: ["holdings"], queryFn: () => portfolioApi.holdings(), enabled: open });
  const funds = useQuery({
    queryKey: ["funds", query],
    queryFn: () => fundsApi.search(query),
    enabled: isSearching,
    staleTime: 600_000,
  });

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

  const words = query.toLowerCase().split(/\s+/);
  const mine: Found[] = (holdings.data ?? [])
    .map((item) => ({
      key: `${item.asset_type}:${item.ref}`,
      to: holdingLink(item.asset_type, item.ref) ?? "",
      title: item.name,
      sub: `You hold this. ${ASSET_NAMES[item.asset_type] ?? item.asset_type}`,
    }))
    .filter((item) => item.to && words.every((word) => item.title.toLowerCase().includes(word)))
    .slice(0, 5);
  const known = new Set(mine.map((item) => item.to));
  const others: Found[] = (funds.data ?? [])
    .map((fund) => ({
      key: String(fund.scheme_code),
      to: `/funds/${fund.scheme_code}`,
      title: fund.scheme_name ?? "",
      sub: "Mutual fund",
    }))
    .filter((item) => !known.has(item.to))
    .slice(0, 12);
  const found = isSearching ? [...mine, ...others] : [];

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") return close(true);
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
        onClick={() => setOpen(true)}
      >
        <SearchIcon size={18} aria-hidden />
      </button>
      <div className="search-box" inert={!open}>
        <SearchIcon size={18} aria-hidden />
        <input
          ref={input}
          type="text"
          aria-label="Search your holdings and all funds"
          placeholder="Search your holdings and all funds"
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
          {found.map((item) => (
            <Link key={item.key} to={item.to} onClick={() => close()}>
              <span className="option-title">{item.title}</span>
              <span className="sub">{item.sub}</span>
            </Link>
          ))}
          {!found.length && (
            <p className="hint" role="status">
              {funds.isFetching ? "Searching…" : "Nothing matches those words."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
