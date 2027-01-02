import { ChevronDown, CircleAlert, type LucideIcon, Trash2 } from "lucide-react";
import {
  type ButtonHTMLAttributes,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { ApiError } from "../api/client";
import { afterPress, type Control, CONTROLS, isTyped, plainName, problemOf } from "../lib/problems";
import { usePull } from "../lib/pull";
import { hostToasts } from "../lib/toasts";
import { ShowInTheWay } from "./ShowInTheWay";
import { useGhost } from "./Skeleton";

/** Set once someone tried to send a form too early. From then on every field in it shows what is wrong. */
export const Tried = createContext(0);

type FieldProps = {
  label: string;
  hint?: ReactNode;
  /** Something to look at that does not stop the form. It takes the place of the hint. */
  check?: ReactNode;
  className?: string;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode;
};

/** The rupee sign stands inside the box, so in the label it is only there to be read out. */
function withoutSign(label: string): ReactNode {
  const [before, after] = label.split(" (₹)");
  if (after === undefined) return label;
  return (
    <>
      {before}
      <span className="visually-hidden"> (₹)</span>
      {after}
    </>
  );
}

/** A question with its label above it. It is checked when it is left, and says how to fix what is wrong. */
export function Field({ label, hint, check, className = "", children }: FieldProps) {
  const id = useId();
  const isGhost = useGhost(); // then its label belongs to nothing, so only the real field is found by it
  const root = useRef<HTMLDivElement>(null);
  const tried = useContext(Tried);
  const [left, setLeft] = useState(false);
  const [typing, setTyping] = useState(false);
  // Pressing the main button asks for the problems, also in the field that is being filled in
  useLayoutEffect(() => setTyping(false), [tried]);
  const [problem, setProblem] = useState<string | null>(null);
  const [, look] = useReducer((count: number) => count + 1, 0);
  // After every change, because the answer lives in the input
  useLayoutEffect(() => {
    const input = root.current?.querySelector<Control>(CONTROLS);
    setProblem(input && !typing && (left || tried) ? problemOf(input, plainName(label)) : null);
  });
  const text = problem ?? check ?? hint;
  return (
    <div
      ref={root}
      className={`field ${check && !problem ? "field-check" : ""} ${className}`}
      onInput={(event) => {
        if (!isTyped(event.target)) return;
        setTyping(true);
        look();
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          afterPress(() => {
            setTyping(false);
            setLeft(true);
          });
        }
      }}
    >
      <label htmlFor={isGhost ? undefined : id}>{withoutSign(label)}</label>
      {children({ id, "aria-describedby": text ? `${id}-hint` : undefined, "aria-invalid": problem ? true : undefined })}
      {text && (
        <p className={problem ? "field-error" : "hint"} id={`${id}-hint`} role={problem ? "alert" : undefined}>
          {problem && <CircleAlert size={14} aria-hidden />}
          <span>{text}</span>
        </p>
      )}
    </div>
  );
}

export function Button({
  kind = "plain",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "primary" | "plain" | "quiet" | "danger" }) {
  return <button type="button" {...props} className={`button button-${kind} ${props.className ?? ""}`} />;
}

/** `reveal` brings it into view, for a problem with something further down the page. */
export function ErrorNote({ error, reveal }: { error: unknown; reveal?: boolean }) {
  const note = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error && reveal) note.current?.scrollIntoView?.({ block: "center" });
  }, [error, reveal]);
  if (!error) return null;
  const message = error instanceof ApiError ? error.message : "This page ran into a problem. Reload it and try again.";
  const inTheWay = error instanceof ApiError && error.inTheWay;
  return (
    <div ref={note} className="error-note" role="alert">
      <p>{message}</p>
      {inTheWay && <ShowInTheWay transaction={inTheWay} />}
    </div>
  );
}

/** The heading of a card, with a picture of what it is about. */
export function Title({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <h2 className="title">
      <Icon size={18} aria-hidden />
      <span>{children}</span>
    </h2>
  );
}

export function Loading({ what }: { what: string }) {
  return <p className="loading">Loading {what}…</p>;
}

type EmptyProps = {
  title: string;
  icon?: LucideIcon;
  /** What to do first, second and third. */
  steps?: string[];
  action?: ReactNode;
  children?: ReactNode;
};

/** An empty page says what will be here and how to get there. */
export function Empty({ title, icon: Icon, steps, action, children }: EmptyProps) {
  return (
    <div className="empty">
      {Icon && (
        <span className="stat-icon">
          <Icon size={20} aria-hidden />
        </span>
      )}
      <h2>{title}</h2>
      {children}
      {steps && (
        <ol>
          {steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      {action}
    </div>
  );
}

type FoldProps = {
  title: ReactNode;
  /** The main point, so nobody has to open it to know. */
  summary?: ReactNode;
  children: ReactNode;
  open?: boolean;
  /** Remembers under this name whether it was open. */
  remember?: string;
  card?: boolean;
  /** For deleting something: a red frame, so nobody opens it by mistake. */
  danger?: boolean;
};

/** Less important things behind one line. What is inside is only drawn once it is opened. */
export function Fold({ title, summary, children, open = false, remember, card, danger }: FoldProps) {
  const key = `fold-${remember}`;
  const [isOpen, setOpen] = useState(() => {
    const last = remember && localStorage.getItem(key);
    return last ? last === "open" : open;
  });
  const [drawn, setDrawn] = useState(isOpen || !remember);
  return (
    <details
      className={["fold", card && "card", danger && "danger-zone"].filter(Boolean).join(" ")}
      open={isOpen}
      onToggle={(event) => {
        const next = event.currentTarget.open;
        if (next === isOpen) return;
        setOpen(next);
        if (next) setDrawn(true);
        if (remember) localStorage.setItem(key, next ? "open" : "closed");
      }}
    >
      <summary>
        <span>
          <span className="fold-title">
            {danger && <Trash2 size={16} aria-hidden />}
            {title}
          </span>
          {summary && <span className="sub">{summary}</span>}
        </span>
        <ChevronDown size={18} aria-hidden />
      </summary>
      {drawn && <div className="fold-body">{children}</div>}
    </details>
  );
}

/** One way to end or delete something, with what it does. Kept away from the everyday buttons. */
export function Ending({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="ending">
      <p className="hint">{text}</p>
      {children}
    </div>
  );
}

type DialogProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  narrow?: boolean;
  /** Keeps one height whatever is inside, for forms with a list that opens. */
  steady?: boolean;
  /** One height for one question after the other, so the buttons stay where they are. */
  question?: boolean;
  /** A little wider, for a form in steps. */
  form?: boolean;
  /** At the right side of the page, for a closer look at one thing in a list. */
  side?: boolean;
};

export function Dialog({ title, onClose, children, wide, narrow, steady, question, form, side }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const pull = usePull(ref, onClose);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const root = document.documentElement;
    if (!document.querySelector("dialog[open]")) root.style.setProperty("--scrollbar", `${window.innerWidth - root.clientWidth}px`);
    if (!dialog.open) dialog.showModal?.();
    const release = hostToasts(dialog);
    return () => {
      release();
      dialog.close?.();
    };
  }, []);
  const size = [
    wide && "dialog-wide",
    narrow && "dialog-narrow",
    steady && "dialog-steady",
    question && "dialog-question",
    form && "dialog-form",
    side && "dialog-side",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <dialog
      ref={ref}
      className={`dialog ${size}`}
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      <header className="dialog-head" {...pull}>
        <h2 id={heading}>{title}</h2>
        <Button kind="quiet" onClick={onClose}>
          Close
        </Button>
      </header>
      {children}
    </dialog>
  );
}
