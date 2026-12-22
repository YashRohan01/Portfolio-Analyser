import { CircleCheck, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { dismiss, type Toast, TOAST_LIFE, useToasts } from "../lib/toasts";

/** Short messages about what was just done. Each goes away by itself after four seconds. */
export function Toasts() {
  const toasts = useToasts();
  return (
    <div className="toasts" role="status">
      {toasts.map((item) => (
        <Message key={item.id} toast={item} />
      ))}
    </div>
  );
}

function Message({ toast }: { toast: Toast }) {
  const [held, setHeld] = useState(false); // stays while the pointer or the focus is on it
  const left = useRef(TOAST_LIFE);
  useEffect(() => {
    if (held) return;
    const started = Date.now();
    const timer = setTimeout(() => dismiss(toast.id), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(1000, left.current - (Date.now() - started));
    };
  }, [held, toast.id]);
  return (
    <div
      className="toast"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <CircleCheck size={18} aria-hidden />
      <span>{toast.text}</span>
      <button type="button" className="icon-button" aria-label="Close message" onClick={() => dismiss(toast.id)}>
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
