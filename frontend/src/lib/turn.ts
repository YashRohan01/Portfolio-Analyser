import { useEffect, useState, useSyncExternalStore } from "react";
import { ApiError } from "../api/client";

/** One action every few seconds. The server decides; this only shows the wait on the buttons. */

export const TURN_SECONDS = 5;

function makeTurn() {
  let readyAt = 0;
  const listeners = new Set<() => void>();
  const wait = (seconds: number) => {
    readyAt = Date.now() + seconds * 1000;
    for (const listener of listeners) listener();
  };
  return {
    readyAt: () => readyAt,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    used: () => wait(TURN_SECONDS),
    /** The server refused because it was too soon. */
    refused: (error: unknown) => {
      if (error instanceof ApiError && error.status === 429 && error.retryAfter) wait(error.retryAfter);
    },
    reset: () => wait(0),
  };
}

export type Turn = ReturnType<typeof makeTurn>;

/** Saving and speaking wait separately, so a spoken transaction can be saved as soon as it is checked. */
export const saveTurn = makeTurn();
export const voiceTurn = makeTurn();

const secondsLeft = (turn: Turn) => Math.max(0, Math.ceil((turn.readyAt() - Date.now()) / 1000));

/** The seconds to wait, counting down to 0. */
export function useWait(turn: Turn): number {
  const readyAt = useSyncExternalStore(turn.subscribe, turn.readyAt);
  const [left, setLeft] = useState(() => secondsLeft(turn));
  useEffect(() => {
    const tick = () => setLeft(secondsLeft(turn));
    tick();
    if (readyAt <= Date.now()) return;
    const timer = setInterval(() => {
      tick();
      if (Date.now() >= readyAt) clearInterval(timer);
    }, 200);
    return () => clearInterval(timer);
  }, [turn, readyAt]);
  return left;
}

export const waitText = (seconds: number) => `Ready in ${seconds} ${seconds === 1 ? "second" : "seconds"}`;
