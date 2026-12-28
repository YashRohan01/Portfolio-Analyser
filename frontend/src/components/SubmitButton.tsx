import { type ReactNode, useId, useRef, useState } from "react";
import type { Problem } from "../lib/problems";
import { useReason } from "../lib/reason";
import { Button } from "./ui";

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

  useReason(isShown, () => setOpen(false), button, reason);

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
