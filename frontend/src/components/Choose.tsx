import { ChevronDown, type LucideIcon } from "lucide-react";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

export type Choice<Value extends string = string> = {
  value: Value;
  label: string;
  sub?: ReactNode;
  color?: string;
  icon?: LucideIcon;
};

/** What a Field gives to its control. */
type FieldProps = { id?: string; "aria-describedby"?: string; "aria-invalid"?: true };

const GAP = 6;
const EDGE = 8;
const SHORT = 32; // letters of names that fit in a button
const TALLEST = 354; // ends in the middle of a row, so it shows that there is more below

/** Where a list fits under or above its button, and how tall it may be there. */
export function placeList(button: DOMRect, wanted: number, screen: { width: number; height: number }) {
  const below = screen.height - button.bottom - GAP - EDGE;
  const above = button.top - GAP - EDGE;
  const height = Math.min(wanted, TALLEST);
  const isBelow = height <= below || below >= above;
  const room = Math.min(TALLEST, isBelow ? below : above);
  return { isBelow, room, top: isBelow ? button.bottom + GAP : button.top - GAP - Math.min(height, room) };
}

/** Puts an open list over everything else, also over a dialog, and closes it when the page moves under it. */
function useList(open: boolean, close: () => void, root: RefObject<HTMLElement | null>, list: RefObject<HTMLElement | null>, value: string) {
  useLayoutEffect(() => {
    const popup = list.current;
    const button = root.current?.querySelector("button");
    if (!open || !popup || !button) return;
    if (!popup.matches(":popover-open")) popup.showPopover?.();
    const box = button.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    popup.style.minWidth = `${Math.min(box.width, width - 2 * EDGE)}px`;
    popup.style.maxWidth = `${width - 2 * EDGE}px`;
    const place = placeList(box, popup.scrollHeight, { width, height: window.innerHeight });
    popup.style.maxHeight = `${place.room}px`;
    popup.style.top = `${place.top}px`;
    popup.style.left = `${Math.max(EDGE, Math.min(box.left, width - popup.offsetWidth - EDGE))}px`;
    popup.dataset.side = place.isBelow ? "below" : "above";
  }, [open, root, list, value]); // a tick can move the button, when the page around it changes

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) close();
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", outside, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", close);
    };
  });
}

type ListProps = FieldProps & {
  choices: Choice[];
  isChosen: (index: number) => boolean;
  /** What the closed button says. */
  shown: ReactNode;
  value: string;
  onPick: (index: number) => void;
  required?: boolean;
  many?: boolean;
  /** Can't be picked now. */
  isOff?: (index: number) => boolean;
  "aria-label"?: string;
  "data-problem"?: string;
};

/** The button and its list. The focus stays on the button, and the arrow keys move through the list. */
function Dropdown({ choices, isChosen, shown, value, onPick, required, many, isOff, ...field }: ListProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const close = () => setOpen(false);
  useList(open, close, root, list, value);

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const openUp = () => {
    setActive(
      Math.max(
        0,
        choices.findIndex((_, index) => isChosen(index)),
      ),
    );
    setOpen(true);
  };
  const pick = (index: number) => {
    if (isOff?.(index)) return;
    onPick(index);
    if (!many) close();
  };

  const find = (letter: string) => {
    const now = Date.now();
    typed.current = { text: now - typed.current.at > 700 ? letter : typed.current.text + letter, at: now };
    const found = choices.findIndex((item) => item.label.toLowerCase().startsWith(typed.current.text.toLowerCase()));
    if (found >= 0) setActive(found);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const { key } = event;
    const last = choices.length - 1;
    if (!open) {
      if (key === "ArrowDown" || key === "ArrowUp") {
        event.preventDefault();
        openUp();
      }
      return;
    }
    if (key === "Tab") return close();
    if (key === "Escape") {
      event.preventDefault(); // closes the list, not the dialog around it
      event.stopPropagation();
      return close();
    }
    const to = { ArrowDown: active === last ? 0 : active + 1, ArrowUp: active === 0 ? last : active - 1, Home: 0, End: last }[
      key
    ];
    if (to !== undefined) setActive(to);
    else if (key === "Enter" || key === " ") pick(active);
    else if (key.length === 1 && !event.ctrlKey && !event.metaKey) return find(key);
    else return;
    event.preventDefault();
  };

  return (
    <div ref={root} className="choose">
      <button
        {...field}
        ref={button}
        type="button"
        role="combobox"
        className="choose-button"
        data-choice
        value={value}
        aria-required={required || undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? close() : openUp())}
        onKeyDown={onKeyDown}
        onBlur={close}
      >
        <span className={value ? undefined : "choose-none"}>{shown}</span>
        <ChevronDown size={18} aria-hidden />
      </button>
      {open && (
        <ul
          ref={list}
          id={`${id}-list`}
          className="choose-list"
          popover="manual"
          role="listbox"
          aria-multiselectable={many || undefined}
          aria-label={field["aria-label"] ?? button.current?.labels?.[0]?.textContent ?? undefined}
        >
          {choices.map((item, index) => (
            <li
              key={item.value}
              id={`${id}-${index}`}
              role="option"
              aria-selected={isChosen(index)}
              aria-disabled={isOff?.(index) || undefined}
              data-active={index === active || undefined}
              onPointerMove={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()} // the button keeps the focus. Safari ignores a tap after a cancelled "pointerdown"
              onClick={() => pick(index)}
            >
              <i className={many && item.value ? "mark mark-check" : "mark"} aria-hidden />
              {item.color && <i className="dot" style={{ background: item.color }} aria-hidden />}
              {item.icon && <item.icon size={18} aria-hidden />}
              <span>
                {item.label}
                {item.sub && <span className="sub">{item.sub}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type ChooseProps<Value extends string> = FieldProps & {
  value: Value;
  choices: readonly Choice<Value>[];
  onChange: (value: Value) => void;
  required?: boolean;
  "aria-label"?: string;
  "data-problem"?: string;
};

/** One of several, each with a radio button. */
export function Choose<Value extends string>({ value, choices, onChange, ...rest }: ChooseProps<Value>) {
  const chosen = choices.find((item) => item.value === value);
  return (
    <Dropdown
      {...rest}
      choices={[...choices]}
      value={value}
      shown={
        <>
          {chosen?.color && <i className="dot" style={{ background: chosen.color }} aria-hidden />}
          {chosen?.icon && <chosen.icon size={18} aria-hidden />}
          {chosen?.label ?? "Choose one"}
        </>
      }
      isChosen={(index) => choices[index].value === value}
      onPick={(index) => choices[index].value !== value && onChange(choices[index].value)}
    />
  );
}

type ManyProps = FieldProps & {
  values: string[];
  choices: readonly Choice[];
  onChange: (values: string[]) => void;
  /** Names the state in which nothing is left out, such as "All accounts". */
  all: string;
  /** How many can be ticked at once. */
  most?: number;
  "aria-label"?: string;
};

/**
 * Any number of several, each with a checkbox. "All" is a radio button above them: it is chosen while nothing is
 * ticked, and choosing it clears every tick.
 */
export function ChooseMany({ values, choices, onChange, all, most = Infinity, ...rest }: ManyProps) {
  const items: Choice[] = [{ value: "", label: all }, ...choices];
  const names = choices.filter((item) => values.includes(item.value)).map((item) => item.label);
  return (
    <Dropdown
      {...rest}
      many
      choices={items}
      value={values.join() || "all"}
      shown={names.length > 1 && names.join().length > SHORT ? `${names.length} chosen` : names.join(" and ") || all}
      isOff={(index) => index > 0 && values.length >= most && !values.includes(items[index].value)}
      isChosen={(index) => (index ? values.includes(items[index].value) : !values.length)}
      onPick={(index) => {
        const { value } = items[index];
        onChange(!index ? [] : values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
      }}
    />
  );
}
