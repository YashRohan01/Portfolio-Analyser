import { useSyncExternalStore } from "react";

export type Toast = { id: number; text: string };

export const TOAST_LIFE = 4000;

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function change(next: Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

export function toast(text: string) {
  change([...toasts, { id: nextId++, text }].slice(-3)); // more than three would cover the page
}

export const dismiss = (id: number) => change(toasts.filter((item) => item.id !== id));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useToasts = () => useSyncExternalStore(subscribe, () => toasts);
