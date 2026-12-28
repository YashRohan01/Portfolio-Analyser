import { Check, Ellipsis, type LucideIcon } from "lucide-react";
import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HoldButton } from "./HoldButton";

export type MenuItem = {
  label: string;
  icon: LucideIcon;
  onSelect: () => void;
  /** Has to be held down, for anything that deletes. */
  hold?: boolean;
  /** Looks like something that deletes, and leads to a dialog that asks first. */
  danger?: boolean;
  disabled?: boolean;
  /** The one that is open now, where the items are pages. */
  chosen?: boolean;
};

type Props = {
  label: string;
  items: (MenuItem | false | null | undefined)[];
  busy?: boolean;
  /** Three dots unless it is something else. */
  icon?: LucideIcon;
  className?: string;
  /** Opens to the right of its button instead of below it. */
  beside?: boolean;
};

const GAP = 6;
const EDGE = 8;

/** Where the menu fits, and the point of the button it should grow out of. */
export function placeMenu(button: DOMRect, menu: { width: number; height: number }, screen: { width: number; height: number }) {
  const left = Math.max(EDGE, Math.min(button.right - menu.width, screen.width - menu.width - EDGE));
  const below = button.bottom + GAP + menu.height + EDGE <= screen.height || button.top < menu.height + GAP + EDGE;
  const top = below ? button.bottom + GAP : button.top - GAP - menu.height;
  const origin = `${button.left + button.width / 2 - left}px ${below ? -GAP : menu.height + GAP}px`;
  return { left, top, origin };
}

/** The actions of one row behind a single button. The menu opens out of the button that was pressed. */
export function Menu({ label, items, busy, icon: Icon = Ellipsis, className = "icon-button", beside }: Props) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const shown = items.filter((item): item is MenuItem => !!item);

  const close = (backToButton = true) => {
    setOpen(false);
    if (backToButton) button.current?.focus();
  };

  useLayoutEffect(() => {
    if (!open || !menu.current || !button.current) return;
    const around = button.current.getBoundingClientRect();
    const place = placeMenu(
      around,
      { width: menu.current.offsetWidth, height: menu.current.offsetHeight },
      { width: document.documentElement.clientWidth, height: window.innerHeight },
    );
    if (beside) {
      const top = Math.max(EDGE, Math.min(around.top, window.innerHeight - menu.current.offsetHeight - EDGE));
      Object.assign(place, { left: around.right + GAP, top, origin: `${-GAP}px ${around.top + around.height / 2 - top}px` });
    }
    Object.assign(menu.current.style, { left: `${place.left}px`, top: `${place.top}px`, transformOrigin: place.origin });
    menu.current.querySelector<HTMLElement>("[role=menuitem]")?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    const away = () => setOpen(false);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("scroll", away, true);
    window.addEventListener("resize", away);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("scroll", away, true);
      window.removeEventListener("resize", away);
    };
  }, [open]);

  const onKeyDown = (event: KeyboardEvent) => {
    const all = [...(menu.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? [])];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      event.preventDefault();
      all[(index + all.length) % all.length]?.focus();
    };
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(all.length - 1);
    else if (event.key === "Tab") close(false);
    else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        title={className === "icon-button" ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen(!open)}
      >
        <Icon size={18} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div ref={menu} className="menu" role="menu" aria-label={label} onKeyDown={onKeyDown}>
            {shown.map(({ label: text, icon: Icon, onSelect, hold, danger, disabled, chosen }) => {
              const content = (
                <>
                  <Icon size={16} aria-hidden />
                  {text}
                  {chosen && <Check size={16} className="side-check" aria-hidden />}
                </>
              );
              const select = () => {
                close(!hold);
                onSelect();
              };
              return hold ? (
                <HoldButton key={text} role="menuitem" className="menu-item menu-danger" disabled={disabled} onConfirm={select}>
                  {content}
                </HoldButton>
              ) : (
                <button
                  key={text}
                  type="button"
                  role="menuitem"
                  className={`menu-item ${danger ? "menu-danger" : ""}`}
                  aria-current={chosen ? "page" : undefined}
                  disabled={disabled}
                  onClick={select}
                >
                  {content}
                </button>
              );
            })}
          </div>,
          button.current?.closest("dialog") ?? document.body,
        )}
    </>
  );
}
