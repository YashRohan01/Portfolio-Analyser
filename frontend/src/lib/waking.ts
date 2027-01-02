import { useSyncExternalStore } from "react";

/** A free host stops Kosh when nobody has used it for a quarter of an hour, and starts it again for the next visitor. */
const SLEEPS_AFTER = 10 * 60_000; // a little sooner, so it is never missed
const LONG = 4000; // a server that is awake has nearly always answered by then

let answeredAt = -Infinity;
let waiting = 0;
const listeners = new Set<() => void>();

function count(change: number) {
  waiting += change;
  listeners.forEach((tell) => tell());
}

/** Passes the answer on. While it takes long and the server may have been asleep, the page says so. */
export async function noticeSleep<Answer>(asked: Promise<Answer>): Promise<Answer> {
  let isCounted = false;
  const timer =
    Date.now() - answeredAt > SLEEPS_AFTER
      ? setTimeout(() => {
          isCounted = true;
          count(1);
        }, LONG)
      : undefined;
  try {
    const answer = await asked;
    answeredAt = Date.now();
    return answer;
  } finally {
    clearTimeout(timer);
    if (isCounted) count(-1);
  }
}

export const useWaking = () =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => waiting > 0,
  );
