import { CircleCheck } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { afterPress, isTyped, problemsIn, whyNot } from "../lib/problems";
import { Button, ErrorNote, Tried } from "./ui";

/** Where someone is in a longer form: a bar with one section for each step, filled up to this one. Steps can be opened directly when everything was filled in before. */
export function Progress({ titles, at, onPick }: { titles: string[]; at: number; onPick?: (step: number) => void }) {
  return (
    <nav className="progress" aria-label="Steps">
      <p className="progress-count">
        Step {at + 1} of {titles.length}
      </p>
      <ol>
        {titles.map((title, index) => {
          const state = index === at ? "now" : index < at ? "done" : "";
          return (
            <li key={title} className={state} aria-current={index === at ? "step" : undefined}>
              <i className="progress-bar" aria-hidden />
              {onPick ? (
                <button type="button" className="progress-step" onClick={() => onPick(index)}>
                  <b>{title}</b>
                </button>
              ) : (
                <span className="progress-step">
                  <b>{title}</b>
                  {state === "done" && <CircleCheck size={16} role="img" aria-label="Done" />}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export type Step = { title: string; content: ReactNode };

type Props = {
  /** The words on the main button, which always sits at the bottom right. */
  submit: string;
  onSubmit: () => void;
  busy?: boolean;
  /** Said instead of `submit` while busy. */
  busyText?: string;
  /** Another reason why this can't be sent yet. */
  blocked?: string | false | null;
  error?: unknown;
  onBack?: () => void;
  children?: ReactNode;
  /** A long form in parts. Each part is checked before the next one opens. */
  steps?: Step[];
  /** Everything was filled in before, so any step can be opened and saved from. */
  saved?: boolean;
  className?: string;
  /** Other ways to answer, at the left of the main button and away from it. */
  aside?: ReactNode;
};

/**
 * Every form in the app. Fields are checked when they are left. The main button says what is missing,
 * and pressing it too early marks those fields and goes to the first one.
 */
export function Form({ submit, onSubmit, busy, busyText, blocked, error, onBack, children, steps, saved, className = "", aside }: Props) {
  const form = useRef<HTMLFormElement>(null);
  const [tried, setTried] = useState(0); // how often the main button was pressed too early
  const [reason, setReason] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [, look] = useReducer((count: number) => count + 1, 0);
  const at = steps ? Math.min(step, steps.length - 1) : 0;
  const isLast = !steps || at === steps.length - 1;

  // After every change, because the answers live in the inputs
  useLayoutEffect(() => setReason((form.current && whyNot(problemsIn(form.current))) || (isLast && blocked) || null));

  const moved = useRef(false);
  const go = (to: number) => {
    moved.current = true;
    setTried(0);
    setStep(to);
  };
  useEffect(() => {
    if (!moved.current) return;
    form.current?.querySelector<HTMLElement>(".form-body input, .form-body [data-choice]")?.focus();
  }, [at]);

  const send = () => {
    const [first] = problemsIn(form.current!);
    if (first) {
      setTried(tried + 1);
      first.input.closest("details")?.setAttribute("open", "");
      first.input.focus();
      return;
    }
    if (busy) return;
    if (!isLast && !saved) return go(at + 1);
    if (!blocked) onSubmit();
  };
  const back = at > 0 ? () => go(at - 1) : onBack;

  return (
    <Tried value={tried}>
      <form
        ref={form}
        noValidate
        className={`form ${tried ? "tried" : ""} ${className}`}
        onInput={(event) => isTyped(event.target) && look()}
        onBlur={() => afterPress(look)}
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation(); // a dialog opened from a form sits inside it for React
          send();
        }}
      >
        {steps && steps.length > 1 && <Progress titles={steps.map((item) => item.title)} at={at} onPick={saved ? go : undefined} />}
        <div className="form-body" key={at}>
          {steps ? steps[at].content : children}
        </div>
        <ErrorNote error={error} />
        <footer className="form-foot">
          {aside && <div className="form-aside">{aside}</div>}
          <p className="hint" id="why-not" role="status">
            {!busy && reason}
          </p>
          <div className="actions">
            {back && <Button onClick={back}>Back</Button>}
            {saved && !isLast && <Button onClick={() => go(at + 1)}>Next</Button>}
            <Button type="submit" kind="primary" disabled={busy} aria-disabled={!!reason || undefined} aria-describedby="why-not">
              {busy && busyText ? busyText : isLast || saved ? submit : "Continue"}
            </Button>
          </div>
        </footer>
      </form>
    </Tried>
  );
}
