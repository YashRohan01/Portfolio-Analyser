import { ChevronDown, CircleAlert } from "lucide-react";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Logo, type LogoProps } from "./Logo";
import { ErrorNote, Field } from "./ui";

export type Option = { key: string | number; title: string; sub?: ReactNode; /** Whose logo stands before it. */ logo?: LogoProps };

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
  /** `empty` is a warning, not a hint. */
  warn?: boolean;
  /** There is a list before anything is typed, so a click on the box opens it. */
  browse?: boolean;
  error?: unknown;
  /** The one that is picked now. */
  chosen?: Option["key"];
  /** What to do while nothing is picked yet. */
  missing?: string;
  required?: boolean;
  /**
   * A sentence with this many letters at most, not a name. The box then looks like any other, what is in it isn't
   * selected at once, and the list opens above it, because such a box comes last and a keyboard may be below it.
   */
  sentence?: number;
  /** Whose logo stands inside the box, before what is chosen. */
  logo?: LogoProps;
  /** How many letters the text can have. */
  longest?: number;
};

/** A search box with a list that opens over whatever is below it, so nothing around it moves. */
export function Combobox({
  label,
  hint,
  check,
  example,
  text,
  onText,
  options,
  onPick,
  empty,
  warn,
  browse,
  error,
  missing,
  required,
  chosen,
  sentence,
  logo,
  longest,
}: Props) {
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

  useEffect(() => {
    if (!sentence || !isShown) return;
    list.current?.parentElement?.scrollIntoView?.({ block: "nearest" });
    input.current?.scrollIntoView?.({ block: "nearest" }); // last, because it matters more where there is little room
  }, [sentence, isShown]);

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
    <Field label={label} hint={hint} check={check} className={sentence ? "combobox combobox-above" : "combobox"}>
      {(field) => (
        <div
          className={logo ? "combobox-box has-logo" : "combobox-box"}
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
            aria-required={required || undefined}
            data-problem={missing}
            autoComplete="off"
            spellCheck={!!sentence}
            maxLength={sentence ?? longest}
            value={text}
            onFocus={(event) => !sentence && event.target.select()}
            onClick={() => browse && setOpen(true)}
            onChange={(event) => {
              onText(event.target.value);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
          />
          {logo && <Logo {...logo} />}
          {!sentence && (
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
          )}
          {isShown && (
            <div className="combobox-list">
              {!!error && <ErrorNote error={error} />}
              {!error && !items.length && (
                <p className={warn ? "combobox-warning" : "hint"} role="status">
                  {warn && <CircleAlert size={16} aria-hidden />}
                  <span>{empty}</span>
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
                    {item.logo && <Logo {...item.logo} />}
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
