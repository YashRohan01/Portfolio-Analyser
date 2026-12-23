import { type MouseEvent, useRef, useState } from "react";

type Options = {
  /** Rows that were ticked on another page of the list stay ticked. */
  acrossPages?: boolean;
};

/** Which rows are ticked. Holding Shift ticks everything between the last row and this one. */
export function useSelection<Key extends string | number>(ids: Key[], { acrossPages = false }: Options = {}) {
  const [chosen, setChosen] = useState<ReadonlySet<Key>>(new Set());
  const last = useRef<Key | null>(null);
  const here = ids.filter((id) => chosen.has(id));
  const all = ids.length > 0 && here.length === ids.length;

  const toggle = (id: Key, event?: MouseEvent) => {
    const next = new Set(chosen);
    const on = !chosen.has(id);
    const from = last.current === null ? -1 : ids.indexOf(last.current);
    const to = ids.indexOf(id);
    const range = event?.shiftKey && from >= 0 ? ids.slice(Math.min(from, to), Math.max(from, to) + 1) : [id];
    for (const item of range) on ? next.add(item) : next.delete(item);
    last.current = id;
    setChosen(next);
  };

  const toggleAll = () => {
    const next = new Set(acrossPages ? chosen : []);
    for (const id of ids) all ? next.delete(id) : next.add(id);
    setChosen(next);
  };

  return {
    selected: acrossPages ? [...chosen] : here,
    has: (id: Key) => chosen.has(id),
    toggle,
    all,
    toggleAll,
    clear: () => setChosen(new Set()),
  };
}
