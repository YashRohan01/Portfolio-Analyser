import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef } from "react";
import { ApiError } from "../api/client";
import { hostToasts } from "../lib/toasts";

type FieldProps = {
  label: string;
  hint?: ReactNode;
  /** Something to look at. It takes the place of the hint. */
  check?: string;
  children: (props: { id: string; "aria-describedby"?: string }) => ReactNode;
};

export function Field({ label, hint, check, children }: FieldProps) {
  const id = useId();
  const text = check || hint;
  return (
    <div className={`field ${check ? "field-check" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, "aria-describedby": text ? `${id}-hint` : undefined })}
      {text && (
        <p className="hint" id={`${id}-hint`}>
          {text}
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

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof ApiError ? error.message : "Something went wrong. Try again.";
  return (
    <p className="error-note" role="alert">
      {message}
    </p>
  );
}

export function Loading({ what }: { what: string }) {
  return <p className="loading">Loading {what}…</p>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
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
};

export function Dialog({ title, onClose, children, wide, narrow, steady }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal?.();
    const release = hostToasts(dialog);
    return () => {
      release();
      dialog.close?.();
    };
  }, []);
  const size = [wide && "dialog-wide", narrow && "dialog-narrow", steady && "dialog-steady"].filter(Boolean).join(" ");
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
      <header className="dialog-head">
        <h2 id={heading}>{title}</h2>
        <Button kind="quiet" onClick={onClose}>
          Close
        </Button>
      </header>
      {children}
    </dialog>
  );
}
