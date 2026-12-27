import { useQuery } from "@tanstack/react-query";
import { type Activity, activityApi } from "../api/activity";
import type { Id } from "../api/client";
import { counted } from "../lib/parts";
import { useSave } from "../lib/useSave";
import { ShowInTheWay } from "./ShowInTheWay";
import { Button, Dialog, ErrorNote, Loading } from "./ui";

type Props = { ids: Id[]; onClose: () => void; onUndone: () => void };

/** Shows what else goes with the chosen actions before anything is undone. */
export function UndoDialog({ ids, onClose, onUndone }: Props) {
  const plan = useQuery({ queryKey: ["undo-check", ids], queryFn: () => activityApi.check(ids), gcTime: 0, retry: false });
  const undo = useSave(
    activityApi.undo,
    () => {
      onUndone();
      onClose();
    },
    "Undone. “Put back” in the list reverses it.",
  );
  const later = plan.data?.later_count ?? 0;
  const problem = plan.data?.problem;
  const unlisted = later - (plan.data?.later.length ?? 0);
  return (
    <Dialog title={`Undo ${counted(ids.length, "action")}?`} onClose={onClose}>
      <div className="undo">
        {plan.isPending && <Loading what="what this changes" />}
        {plan.data && !problem && (
          <p>
            {later
              ? `${counted(later, "later action")} used the same things, so ${later === 1 ? "it goes" : "they go"} too:`
              : "Everything these actions changed goes back to how it was before. All your other records stay."}
          </p>
        )}
        {plan.data && !problem && later > 0 && (
          <>
            <ul className="undo-list">
              {plan.data.later.map((item) => (
                <Action key={item.id} item={item} />
              ))}
            </ul>
            {unlisted > 0 && <p className="hint">and {unlisted} more</p>}
            <p>Everything else you recorded stays.</p>
          </>
        )}
        {problem && (
          <div className="error-note" role="alert">
            <p>This can't be undone yet. {problem}</p>
            <p>If you want that gone too, close this and tick it as well.</p>
            {plan.data?.in_the_way && <ShowInTheWay transaction={plan.data.in_the_way} />}
          </div>
        )}
        <ErrorNote error={plan.error ?? undo.error} />
        <div className="form-foot">
          <Button
            kind="primary"
            disabled={!plan.data || !!problem || undo.isPending}
            onClick={() => undo.mutate({ ids, later_count: later })}
          >
            {undo.isPending ? "Undoing…" : `Undo ${counted(ids.length + later, "action")}`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

const Action = ({ item }: { item: Activity }) => (
  <li>
    {item.title}
    {item.detail && <span className="sub">{item.detail}</span>}
  </li>
);
