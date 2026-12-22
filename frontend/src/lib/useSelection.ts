import { type MouseEvent, useRef, useState } from "react";

/** Which rows are ticked. Holding Shift ticks everything between the last row and this one. */
export function useSelection(ids: number[]) {
  const [chosen, setChosen] = useState<ReadonlySet<number>>(new Set());
  const last = useRef<number | null>(null);
  const selected = ids.filter((id) => chosen.has(id));

  const toggle = (id: number, event?: MouseEvent) => {
    const next = new Set(chosen);
    const on = !chosen.has(id);
    const from = last.current === null ? -1 : ids.indexOf(last.current);
    const to = ids.indexOf(id);
    const range = event?.shiftKey && from >= 0 ? ids.slice(Math.min(from, to), Math.max(from, to) + 1) : [id];
    for (const item of range) on ? next.add(item) : next.delete(item);
    last.current = id;
    setChosen(next);
  };

  return {
    selected,
    has: (id: number) => chosen.has(id),
    toggle,
    all: ids.length > 0 && selected.length === ids.length,
    toggleAll: () => setChosen(selected.length === ids.length ? new Set() : new Set(ids)),
    clear: () => setChosen(new Set()),
  };
}
