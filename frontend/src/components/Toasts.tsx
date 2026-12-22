import { CircleCheck, CircleQuestionMark, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { dismiss, type Toast, TOAST_LIFE, useToastHost, useToasts } from "../lib/toasts";
import { Button } from "./ui";

/** Short messages about what was just done. Each goes away by itself after four seconds, unless it asks something. */
export function Toasts() {
  const toasts = useToasts();
  const host = useToastHost();
  const list = (
    <div className="toasts" role="status">
      {toasts.map((item) => (
        <Message key={item.id} toast={item} />
      ))}
    </div>
  );
  return host ? createPortal(list, host) : list;
}

function Message({ toast }: { toast: Toast }) {
  const [held, setHeld] = useState(false); // stays while the pointer or the focus is on it
  const left = useRef(TOAST_LIFE);
  useEffect(() => {
    if (held || toast.action) return;
    const started = Date.now();
    const timer = setTimeout(() => dismiss(toast.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(1000, left.current - (Date.now() - started));
    };
  }, [held, toast]);
  return (
    <div
      className="toast"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      {toast.action ? <CircleQuestionMark size={18} aria-hidden /> : <CircleCheck size={18} aria-hidden />}
      <span>{toast.text}</span>
      {toast.action && (
        <Button
          kind="primary"
          onClick={() => {
            dismiss(toast.id);
            toast.action!.run();
          }}
        >
          {toast.action.label}
        </Button>
      )}
      <button type="button" className="icon-button" aria-label="Close message" onClick={() => dismiss(toast.id)}>
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
