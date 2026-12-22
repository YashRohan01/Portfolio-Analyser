import { useEffect, useState } from "react";

export const TYPING_PAUSE = 350;

/** The value once it has stopped changing for a moment, so lists don't change with every key. */
export function useDebounced<T>(value: T, pause = TYPING_PAUSE): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), pause);
    return () => clearTimeout(timer);
  }, [value, pause]);
  return settled;
}
