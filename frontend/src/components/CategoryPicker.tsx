import { ChevronDown } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { Category, PaymentKind } from "../api/categories";
import type { Id } from "../api/client";
import { findCategories } from "../lib/findCategories";
import { CategoryMark, nameWithMain } from "./CategoryChoices";
import { inOrderFor } from "./CategoryFields";
import { Field } from "./ui";

type Props = {
  categories: Category[];
  kind: PaymentKind;
  /** A subcategory, or a main category when no subcategory is chosen. */
  value: Id | null;
  onChange: (id: Id | null) => void;
  /** Names the choice of no category. Left out where one has to be chosen. */
  none?: string;
  hint?: string;
  required?: boolean;
};

type Row = { key: Id | null; label: string; level: "none" | "main" | "part" };

/**
 * One box for the category and its subcategory. Typing searches both. Choosing a category keeps it and opens its
 * subcategories below it, and one of those can then be chosen too.
 */
export function CategoryPicker({ categories, kind, value, onChange, none, hint, required }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState<string | null>(null); // empty while nobody is searching
  const [unfolded, setUnfolded] = useState<Id | null>(null);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const chosen = categories.find((item) => item.id === value);
  const mainId = chosen?.parent_id ?? chosen?.id ?? null;
  const search = typed?.trim() ?? "";
  const usable = inOrderFor(kind, categories).filter((item) => !item.is_hidden || item.id === value || item.id === mainId);
  const groups = findCategories(usable, search);
  const rows: Row[] = [
    ...(none && !search ? [{ key: null, label: none, level: "none" as const }] : []),
    ...groups.flatMap(({ main, parts }): Row[] => [
      { key: main.id, label: main.name, level: "main" },
      ...(search || unfolded === main.id ? parts : []).map((part): Row => ({ key: part.id, label: part.name, level: "part" })),
    ]),
  ];

  // Chosen somewhere else, such as by the payee, so what was typed here no longer counts
  useEffect(() => {
    if (document.activeElement !== input.current) setTyped(null);
  }, [value, kind]);
  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);
  // The subcategories that just opened are what to look at next, so their category goes to the top
  useEffect(() => {
    const row = unfolded && list.current?.querySelector<HTMLElement>("[data-unfolded]");
    if (open && row) row.parentElement!.parentElement!.scrollTop = row.offsetTop - 6;
  }, [open, unfolded]);
  useEffect(() => {
    if (open) list.current?.parentElement?.scrollIntoView?.({ block: "nearest" });
  }, [open]);

  const openUp = () => {
    if (open) return;
    setUnfolded(mainId);
    setActive(-1);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setTyped(null);
  };

  const pick = ({ key, level }: Row) => {
    if (key !== value) onChange(key);
    const hasParts = level === "main" && usable.some((item) => item.parent_id === key);
    if (!hasParts || (key === value && unfolded === key && !search)) return close();
    // Stays open on its subcategories. Closing the list now keeps just the category.
    setTyped(null);
    setUnfolded(key);
    setActive((none ? 1 : 0) + findCategories(usable, "").findIndex((group) => group.main.id === key));
    requestAnimationFrame(() => input.current?.select()); // typing goes on with a new search
  };

  const onText = (text: string) => {
    setTyped(text);
    setOpen(true);
    setUnfolded(null);
    if (!text.trim()) {
      setActive(-1);
      if (value !== null) onChange(null);
      return;
    }
    // The first one that fits, so Enter picks what is looked for and not the category above it
    const [first] = findCategories(usable, text);
    setActive(!first ? -1 : first.isMatch || !first.parts.length ? 0 : 1);
  };

  const leave = () => {
    setOpen(false);
    if (!search) return setTyped(null);
    // Only one can be meant when it is the only one with this name
    const same = rows.filter((row) => row.label.toLowerCase() === search.toLowerCase());
    if (same.length !== 1) return; // what was typed stays, and says that it needs a choice
    onChange(same[0].key);
    setTyped(null);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return openUp();
      if (!rows.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((now) => (now < 0 && step < 0 ? rows.length - 1 : (now + step + rows.length) % rows.length));
    } else if (event.key === "Enter" && open) {
      event.preventDefault(); // picks from the list instead of sending the form
      if (rows[active]) pick(rows[active]);
    } else if (event.key === "Escape" && open) {
      event.preventDefault(); // closes the list, not the dialog around it
      event.stopPropagation();
      close();
    }
  };

  const problem = search
    ? `Choose “${search}” from the list, or empty this box.`
    : required && value === null
      ? "Choose a category from the list."
      : undefined;

  return (
    <Field label="Category" hint={hint} className="combobox">
      {(field) => (
        <div
          className={`combobox-box ${chosen && typed === null ? "has-mark" : ""}`}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) leave();
          }}
        >
          {typed === null && <CategoryMark id={value} />}
          <input
            ref={input}
            {...field}
            type="text"
            placeholder="Type or choose, e.g. cab"
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
            aria-required={required || undefined}
            data-problem={problem}
            autoComplete="off"
            spellCheck={false}
            value={typed ?? (chosen ? nameWithMain(chosen, categories) : "")}
            onFocus={(event) => event.target.select()}
            onClick={openUp}
            onChange={(event) => onText(event.target.value)}
            onKeyDown={onKeyDown}
          />
          <button
            type="button"
            className="icon-button combobox-toggle"
            aria-label={open ? "Close the list" : "Open the list"}
            aria-expanded={open}
            onClick={() => {
              if (open) close();
              else openUp();
              input.current?.focus();
            }}
          >
            <ChevronDown size={18} aria-hidden />
          </button>
          {open && (
            <div className="combobox-list category-list">
              {!rows.length && (
                <p className="hint" role="status">
                  No category has “{search}” in it. Try fewer letters, or add it on the Categories page.
                </p>
              )}
              <ul ref={list} id={`${id}-list`} role="listbox" aria-label="Categories">
                {rows.map((row, index) => (
                  <li
                    key={row.key ?? "none"}
                    id={`${id}-${index}`}
                    className={row.level === "part" ? "option-part" : undefined}
                    role="option"
                    aria-selected={row.key === value}
                    aria-label={row.level === "part" ? nameWithMain(categories.find((item) => item.id === row.key)!, categories) : undefined}
                    data-unfolded={(row.level === "main" && !search && row.key === unfolded) || undefined}
                    data-active={index === active || undefined}
                    onPointerDown={(event) => event.preventDefault()} // the box keeps the focus
                    onClick={() => pick(row)}
                  >
                    <i className={row.key === value ? "mark mark-on" : "mark"} aria-hidden />
                    <CategoryMark id={row.key} />
                    <span className="option-title">{row.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Field>
  );
}
