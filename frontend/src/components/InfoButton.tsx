import { Info } from "lucide-react";
import { useId, useRef, useState } from "react";
import { useReason } from "../lib/reason";

type Props = {
  /** What it explains, such as "Little overlap". */
  about: string;
  children: string;
};

/** An "i" beside a figure. It says how the figure is worked out: under the mouse, by keyboard and when tapped. */
export function InfoButton({ about, children }: Props) {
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
        className="icon-button info-button"
        aria-label={`How this is worked out: ${about}`}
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
        <Info size={16} aria-hidden />
      </button>
      <div ref={box} id={id} className="reason" role="tooltip" popover="manual">
        {children}
      </div>
    </>
  );
}
