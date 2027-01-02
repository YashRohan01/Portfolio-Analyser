import { type ReactNode, useId, useRef, useState } from "react";
import { useReason } from "../lib/reason";

type Props = {
  /** What is said for the button, where its content doesn't say it. */
  label?: string;
  className: string;
  /** What the button shows. */
  button: ReactNode;
  /** What opens beside it. A function is only asked for it once it is open. */
  children: ReactNode | (() => ReactNode);
};

/** Something that says more about itself: under the mouse, by keyboard and when tapped. */
export function Explained({ label, className, button: content, children }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  useReason(open, close, button, box);
  return (
    <>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        aria-describedby={id}
        // A tap also sends these two, but it is a click that should open it there
        onPointerEnter={(event) => event.pointerType !== "touch" && setOpen(true)}
        onPointerLeave={(event) => event.pointerType !== "touch" && close()}
        onFocus={() => setOpen(true)}
        onBlur={close}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !open) return;
          event.preventDefault(); // closes this, not a dialog around it
          event.stopPropagation();
          close();
        }}
      >
        {content}
      </button>
      <div ref={box} id={id} className="reason" role="tooltip" popover="manual">
        {typeof children === "function" ? open && children() : children}
      </div>
    </>
  );
}
