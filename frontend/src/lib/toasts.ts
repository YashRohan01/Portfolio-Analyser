import { useSyncExternalStore } from "react";

/** A toast with an action asks something, so it stays until it is answered. */
export type Toast = { id: number; text: string; action?: { label: string; run: () => void } };

export const TOAST_LIFE = 4000;

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function change(next: Toast[]) {
  toasts = next;
  for (const listener of listeners) listener();
}

export function toast(text: string, action?: Toast["action"]): number {
  const id = nextId++;
  change([...toasts, { id, text, action }].slice(-3)); // more than three would cover the page
  return id;
}

export const dismiss = (id: number) => change(toasts.filter((item) => item.id !== id));

/** The newest one, to show it elsewhere when this page closes. */
export const lastToast = () => toasts.at(-1)?.text;

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Nothing outside an open dialog can be clicked, so toasts are shown inside the topmost one. */
let dialogs: HTMLElement[] = [];

export function hostToasts(dialog: HTMLElement) {
  dialogs = [...dialogs, dialog];
  change(toasts);
  return () => {
    dialogs = dialogs.filter((item) => item !== dialog);
    change(toasts);
  };
}

export const useToastHost = () => useSyncExternalStore(subscribe, () => dialogs.at(-1) ?? null);

export const useToasts = () => useSyncExternalStore(subscribe, () => toasts);
