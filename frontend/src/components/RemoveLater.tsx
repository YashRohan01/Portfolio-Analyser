import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Id } from "../api/client";
import type { Later } from "../api/recurring";
import { longDate, rupees, today } from "../lib/format";
import { ErrorNote } from "./ui";

/** An end in the past: asks whether what was recorded after it goes too. `end` is empty while there is nothing to ask. */
export function useRemoveLater(
  of: "purchase" | "payment",
  id: Id | undefined,
  end: string | null | undefined,
  load: (id: Id, day: string) => Promise<Later>,
) {
  const [remove, setRemove] = useState(true);
  const isPast = !!id && !!end && end < today();
  const found = useQuery({ queryKey: ["later", of, id, end], queryFn: () => load(id!, end!), enabled: isPast });
  const later = isPast ? found.data : undefined;
  return {
    /** Until the answer is there, saving would keep them without having asked. */
    blocked: isPast && found.isPending && `Looking for ${of}s after ${longDate(end)}`,
    body: later?.count ? { remove_later: remove } : {},
    field: isPast && (
      <>
        <ErrorNote error={found.error} />
        {!!later?.count && (
          <div>
            <label className="check">
              <input type="checkbox" checked={remove} onChange={(event) => setRemove(event.target.checked)} />
              Also delete the {later.count === 1 ? of : `${later.count} ${of}s`} after {longDate(end)}, {rupees(later.amount)} in all
            </label>
            <p className="hint">You can undo this under Activity. Untick it to keep them.</p>
          </div>
        )}
      </>
    ),
  };
}
