import { ArrowDown, ArrowUp, CircleCheck, Percent, Plus, Target, Undo2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { type Goal, goalsApi } from "../api/goals";
import { ExpectedReturns } from "../components/ExpectedReturns";
import { GoalForm } from "../components/GoalForm";
import { GoalChip, GoalProgress } from "../components/GoalStatus";
import { Page } from "../components/Layout";
import { LoadFirst } from "../components/LoadFirst";
import { usePages } from "../components/Pager";
import { RowActions } from "../components/RowActions";
import { Handoff } from "../components/Skeleton";
import { Button, Empty, ErrorNote } from "../components/ui";
import { longDate, rupees, share } from "../lib/format";
import { goalIcon } from "../lib/goals";
import { goalsOutline } from "../lib/outlines";
import { useSave } from "../lib/useSave";

type Saved = Goal & { id: string };

export function GoalsPage() {
  const [open, setOpen] = useState<"add" | "returns" | null>(null);
  const [editing, setEditing] = useState<Saved | null>(null);
  const navigate = useNavigate();
  const page = usePages(["goals"], goalsApi.list);
  const items = page.data?.items ?? [];
  const running = items.filter((item) => !item.done_on);
  const order = useSave((ids: string[]) => goalsApi.setOrder(ids), undefined, "Order saved");
  const done = useSave(
    (goal: Saved) => goalsApi.setDone(goal.id, !goal.done_on),
    undefined,
    (goal) => (goal.done_on ? `${goal.name} is open again` : `${goal.name} is done`),
  );
  const remove = useSave((goal: Saved) => goalsApi.remove(goal.id), undefined, "Goal deleted");
  const isBusy = order.isPending || done.isPending || remove.isPending;

  const move = (goal: Saved, by: number) => {
    const ids = running.map((item) => item.id);
    const at = ids.indexOf(goal.id);
    [ids[at], ids[at + by]] = [ids[at + by], ids[at]];
    order.mutate(ids);
  };
  return (
    <Page
      title="Goals"
      lead="What you save for, what counts towards it, and whether you will get there in time."
      actions={
        <>
          <Button onClick={() => setOpen("returns")}>
            <Percent size={16} aria-hidden />
            Expected returns
          </Button>
          <Button kind="primary" onClick={() => setOpen("add")}>
            <Plus size={16} aria-hidden />
            Add goal
          </Button>
        </>
      }
    >
      <ErrorNote error={page.error ?? order.error ?? done.error ?? remove.error} />
      <Handoff data={page.data} outline={goalsOutline} error={page.error} what="your goals">
        {(data) =>
          data.total ? (
            <>
              <dl className="stats">
                <div>
                  <dt>On track</dt>
                  <dd>
                    {data.on_track} of {data.running}
                  </dd>
                </div>
                <div>
                  <dt>Missing each month</dt>
                  <dd>{rupees(data.more_each_month)}</dd>
                  <dd>{Number(data.more_each_month) ? "To reach every goal in time" : "Nothing more is needed"}</dd>
                </div>
                <div>
                  <dt>Investments without a goal</dt>
                  <dd>{rupees(data.without_goal)}</dd>
                  <dd>
                    {Number(data.invested) > 0
                      ? `${share(Number(data.without_goal) / Number(data.invested))} of what you have invested`
                      : "You have no investments yet"}
                  </dd>
                </div>
              </dl>
              <ul className="goals">
                {data.items.map((goal) => {
                  const Icon = goalIcon(goal.kind);
                  const at = running.findIndex((item) => item.id === goal.id);
                  return (
                    <li key={goal.id} className="card">
                      <div className="goal-head">
                        <span className="stat-icon">
                          <Icon size={20} aria-hidden />
                        </span>
                        <div>
                          <h2>
                            <Link to={`/goals/${goal.id}`}>{goal.name}</Link>
                          </h2>
                          <span className="sub">
                            {rupees(goal.target_amount)} in today's money, by {longDate(goal.target_date)}
                          </span>
                        </div>
                        <RowActions
                          of={goal.name}
                          busy={isBusy}
                          onEdit={() => setEditing(goal)}
                          onDelete={() => remove.mutate(goal)}
                          more={[
                            at > 0 && { label: "Move up", icon: ArrowUp, onSelect: () => move(goal, -1) },
                            at >= 0 && at < running.length - 1 && { label: "Move down", icon: ArrowDown, onSelect: () => move(goal, 1) },
                            {
                              label: goal.done_on ? "Open again" : "Mark as done",
                              icon: goal.done_on ? Undo2 : CircleCheck,
                              onSelect: () => done.mutate(goal),
                            },
                          ]}
                        />
                      </div>
                      <p>
                        <GoalChip goal={goal} />
                      </p>
                      <GoalProgress goal={goal} />
                      {goal.sold > 0 && (
                        <p className="notice">
                          Something that counts for it was sold. <Link to={`/goals/${goal.id}`}>Say where the money went</Link>
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
              {page.pager}
              {data.running > 1 && (
                <p className="hint">
                  The first goal is the most important. When several count on the same account, it gets the money first.
                </p>
              )}
            </>
          ) : (
            <Empty
              icon={Target}
              title="Give your money something to work for"
              steps={[
                "Press “Add goal” at the top right. Enter what it costs today and when you need it.",
                "Tick the funds, stocks, deposits or accounts you have put aside for it.",
                "See if you are on track. If not, Kosh shows the monthly amount or the later date that closes the gap.",
              ]}
            />
          )
        }
      </Handoff>
      {open === "add" && <GoalForm onClose={() => setOpen(null)} onSaved={(goal) => navigate(`/goals/${goal.id}`)} />}
      {editing && (
        <LoadFirst
          title={`Edit ${editing.name}`}
          of={["goal", editing.id]}
          load={() => goalsApi.get(editing.id)}
          onClose={() => setEditing(null)}
        >
          {(goal) => <GoalForm existing={goal} onClose={() => setEditing(null)} />}
        </LoadFirst>
      )}
      {open === "returns" && <ExpectedReturns onClose={() => setOpen(null)} />}
    </Page>
  );
}
