import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef, useState } from "react";

export const HOLD_TIME = 900;

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { children: ReactNode; onConfirm: () => void };

/**
 * Has to be held down for a moment, so nothing is deleted by one stray tap.
 * Works with the pointer and with Enter or Space. A screen reader can't hold a button, so there it asks a second time.
 */
export function HoldButton({ children, onConfirm, className = "", disabled, ...props }: Props) {
  const [state, setState] = useState<"idle" | "holding" | "short" | "again">("idle");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const byHand = useRef(false);
  useEffect(() => () => clearTimeout(timer.current), []);

  const start = () => {
    if (disabled) return;
    clearTimeout(timer.current);
    setState("holding");
    timer.current = setTimeout(() => {
      setState("idle");
      onConfirm();
    }, HOLD_TIME);
  };
  const stop = () => {
    if (state !== "holding") return;
    clearTimeout(timer.current);
    setState("short");
    timer.current = setTimeout(() => setState("idle"), 1600);
  };
  const isKey = (key: string) => key === "Enter" || key === " ";

  return (
    <button
      type="button"
      {...props}
      disabled={disabled}
      className={`hold ${state === "holding" ? "holding" : ""} ${className}`}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        byHand.current = true;
        start();
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(event) => event.preventDefault()} // a long press on a phone
      onKeyDown={(event) => {
        if (!isKey(event.key)) return props.onKeyDown?.(event);
        event.preventDefault();
        if (!event.repeat) start();
      }}
      onKeyUp={(event) => isKey(event.key) && stop()}
      onBlur={stop}
      onClick={() => {
        if (byHand.current) {
          byHand.current = false;
          return;
        }
        if (state === "again") {
          setState("idle");
          onConfirm();
        } else setState("again");
      }}
    >
      <span className="hold-fill" aria-hidden />
      <span className="hold-text" aria-live="polite">
        {state === "short" || state === "holding" ? "Keep holding" : state === "again" ? "Press again to confirm" : children}
      </span>
    </button>
  );
}
