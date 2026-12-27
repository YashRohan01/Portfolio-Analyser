import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import type { Problem } from "../lib/problems";
import { Button } from "./ui";

const GAP = 8;
const EDGE = 8;

/** Above the button and in line with its right end, or below it where there is no room above. */
export function placeReason(button: DOMRect, reason: { width: number; height: number }, screen: { width: number }) {
  const above = button.top - GAP - reason.height;
  return {
    top: above >= EDGE ? above : button.bottom + GAP,
    left: Math.max(EDGE, Math.min(button.right, screen.width - EDGE) - reason.width),
  };
}

type Props = {
  busy?: boolean;
  /** The fields that still need the user. */
  problems: Problem[];
  /** Another reason why this can't be sent yet. */
  blocked?: string | false | null;
  children: ReactNode;
};

/**
 * The main button of a form. It is off until everything is filled in, and then says why when the mouse is over it,
 * when the keyboard reaches it and when it is tapped. It isn't `disabled` for the browser, because such a button
 * gets no focus and no taps, so it could not explain itself.
 */
export function SubmitButton({ busy, problems, blocked, children }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLSpanElement>(null);
  const reason = useRef<HTMLDivElement>(null);
  const missing = problems.filter((item) => item.missing);
  const wrong = problems.filter((item) => !item.missing);
  const isOff = !busy && (problems.length > 0 || !!blocked);
  const isShown = open && isOff;

  useLayoutEffect(() => {
    const box = reason.current;
    if (!isShown || !box) return;
    box.showPopover?.();
    const place = () => {
      const width = document.documentElement.clientWidth;
      const { top, left } = placeReason(button.current!.getBoundingClientRect(), { width: box.offsetWidth, height: box.offsetHeight }, { width });
      box.style.top = `${top}px`;
      box.style.left = `${left}px`;
    };
    place();
    const sizes = new ResizeObserver(place); // fields can grow by their errors, and the list gets shorter
    sizes.observe(box);
    sizes.observe(button.current!.closest("form")!);
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || !button.current?.contains(event.target)) setOpen(false);
    };
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    document.addEventListener("pointerdown", outside);
    return () => {
      sizes.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", outside);
      box.hidePopover?.();
    };
  }, [isShown]);

  return (
    <span
      ref={button}
      className="submit"
      // A tap also sends these two, but it is a click that should open the reason there
      onPointerEnter={(event) => event.pointerType !== "touch" && setOpen(true)}
      onPointerLeave={(event) => event.pointerType !== "touch" && setOpen(false)}
    >
      <Button
        type="submit"
        kind="primary"
        disabled={busy}
        aria-disabled={isOff || undefined}
        aria-describedby={isOff ? id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(isOff)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !isShown) return;
          event.preventDefault(); // closes the reason, not the dialog around it
          event.stopPropagation();
          setOpen(false);
        }}
      >
        {children}
      </Button>
      {isOff && (
        <div ref={reason} id={id} className="reason" role="tooltip" popover="manual">
          {missing.length > 0 && (
            <>
              <p>Fill in to continue:</p>
              <ul>
                {missing.map((item, index) => (
                  <li key={index}>{item.title}</li>
                ))}
              </ul>
            </>
          )}
          {wrong.length > 0 && (
            <>
              <p>Check to continue:</p>
              <ul>
                {wrong.map((item, index) => (
                  <li key={index}>
                    {item.title}: {item.text}
                  </li>
                ))}
              </ul>
            </>
          )}
          {!problems.length && <p>{blocked}</p>}
        </div>
      )}
    </span>
  );
}
