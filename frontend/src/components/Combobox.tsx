import { ChevronDown } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ErrorNote, Field } from "./ui";

export type Option = { key: string | number; title: string; sub?: ReactNode };

type Props = {
  label: string;
  /** Below the box. It keeps its place while the list is open. */
  hint: ReactNode;
  /** Something to look at. It takes the place of the hint. */
  check?: string;
  /** Shown inside the empty field. */
  example: string;
  text: string;
  onText: (text: string) => void;
  options: Option[] | undefined;
  onPick: (key: Option["key"]) => void;
  /** Shown in the list instead of options. Left out where any text will do: the list then opens only when it has some. */
  empty?: string;
  error?: unknown;
  /** The one that is picked now. */
  chosen?: Option["key"];
  /** What to do while nothing is picked yet. */
  missing?: string;
};

/** A search box with a list that opens over whatever is below it, so nothing around it moves. */
export function Combobox({ label, hint, check, example, text, onText, options, onPick, empty, error, missing, chosen }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const items = options ?? [];
  const isShown = open && (empty !== undefined || items.length > 0);

  useEffect(() => setActive(-1), [options]);
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const pick = (key: Option["key"]) => {
    onPick(key);
    setOpen(false);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return setOpen(true);
      if (!items.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => (current < 0 && step < 0 ? items.length - 1 : (current + step + items.length) % items.length));
    } else if (event.key === "Enter" && isShown && (empty !== undefined || items[active])) {
      event.preventDefault(); // picks from the list instead of sending the form
      if (items[active]) pick(items[active].key);
    } else if (event.key === "Escape" && isShown) {
      event.preventDefault(); // closes the list, not the dialog around it
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <Field label={label} hint={hint} check={check} className="combobox">
      {(field) => (
        <div
          className="combobox-box"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
          }}
        >
          <input
            ref={input}
            {...field}
            type="text"
            placeholder={example}
            role="combobox"
            aria-expanded={isShown}
            aria-controls={`${id}-list`}
            aria-autocomplete="list"
            aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
            data-problem={missing}
            autoComplete="off"
            spellCheck={false}
            value={text}
            onFocus={(event) => event.target.select()}
            onChange={(event) => {
              onText(event.target.value);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
          />
          <button
            type="button"
            className="icon-button combobox-toggle"
            aria-label={open ? "Close the list" : "Open the list"}
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
              input.current?.focus();
            }}
          >
            <ChevronDown size={18} aria-hidden />
          </button>
          {isShown && (
            <div className="combobox-list">
              {!!error && <ErrorNote error={error} />}
              {!error && !items.length && (
                <p className="hint" role="status">
                  {empty}
                </p>
              )}
              <ul ref={list} id={`${id}-list`} role="listbox" aria-label={label}>
                {items.map((item, index) => (
                  <li
                    key={item.key}
                    id={`${id}-${index}`}
                    role="option"
                    aria-selected={index === active}
                    onPointerDown={(event) => event.preventDefault()} // the box keeps the focus
                    onClick={() => pick(item.key)}
                  >
                    {/* One of these has to be picked. Suggestions for a free text don't need a mark. */}
                    {empty !== undefined && <i className={item.key === chosen ? "mark mark-on" : "mark"} aria-hidden />}
                    <span>
                      <span className="option-title">{item.title}</span>
                      {item.sub && <span className="sub">{item.sub}</span>}
                    </span>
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
