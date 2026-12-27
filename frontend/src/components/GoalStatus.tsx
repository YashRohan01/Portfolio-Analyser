import { useQuery } from "@tanstack/react-query";
import { Target } from "lucide-react";
import { Link } from "react-router-dom";
import { type Goal, goalsApi } from "../api/goals";
import { longDate, rupees, share } from "../lib/format";
import { goalIcon, progressText, statusOf } from "../lib/goals";
import { goalsOfOutline, topGoalsOutline } from "../lib/outlines";
import { Handoff } from "./Skeleton";
import { ErrorNote, Title } from "./ui";

export function GoalChip({ goal }: { goal: Pick<Goal, "status" | "is_due"> }) {
  const { text, look } = statusOf(goal);
  return <span className={look}>{text}</span>;
}

/** How much of the target is expected, as a bar with its words. */
export function GoalProgress({ goal }: { goal: Goal }) {
  const part = Math.min(1, Number(goal.reached));
  return (
    <div className="goal-progress">
      <span className="bar-track" aria-hidden>
        {part > 0 && <i style={{ width: `${part * 100}%` }} />}
      </span>
      {goal.status !== "DONE" && (
        <p>
          <b>{share(part)}</b> of {rupees(goal.target)} {goal.is_due ? "is there" : `expected by ${longDate(goal.target_date)}`}
        </p>
      )}
      <p className="hint">{progressText(goal)}</p>
    </div>
  );
}

/** Which goals a fund, stock or other investment counts for. */
export function GoalsOf({ assetType, refId }: { assetType: string; refId: string }) {
  const goals = useQuery({ queryKey: ["goals", "of", assetType, refId], queryFn: () => goalsApi.of(assetType, refId) });
  return (
    <Handoff data={goals.data} outline={goalsOfOutline(refId)} error={goals.error}>
      {(goals) =>
        goals.length > 0 && (
          <p className="goals-of">
            <span>
              <Target size={16} aria-hidden />
              Counts for
            </span>
            {goals.map((goal) => (
              <Link key={goal.id} to={`/goals/${goal.id}`}>
                {goal.name}, {Number(goal.share)}%
              </Link>
            ))}
          </p>
        )
      }
    </Handoff>
  );
}

const FEW = 3;
const useTopGoals = () => useQuery({ queryKey: ["goals", "top"], queryFn: () => goalsApi.list({ limit: FEW }) });

/** For the portfolio: how much of it isn't meant for anything yet. */
export function WithoutGoal() {
  const goals = useTopGoals();
  return (
    <Handoff data={goals.data} outline={topGoalsOutline} error={goals.error}>
      {({ total, without_goal }) =>
        total > 0 && (
          <p className="goals-of">
            <span>
              <Target size={16} aria-hidden />
              {Number(without_goal) > 0 ? `${rupees(without_goal)} counts for no goal yet` : "All of it counts for a goal"}
            </span>
            <Link to="/goals">See your goals</Link>
          </p>
        )
      }
    </Handoff>
  );
}

/** For the dashboard: the most important goals, by name and status only. What they hold isn't said there. */
export function TopGoals() {
  const goals = useTopGoals();
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={Target}>Goals</Title>
        <Link to="/goals">See all goals</Link>
      </div>
      <ErrorNote error={goals.error} />
      <Handoff data={goals.data} outline={topGoalsOutline} error={goals.error}>
        {({ items, total }) =>
          total ? (
            <ul className="records">
              {items.map((goal) => {
                const Icon = goalIcon(goal.kind);
                return (
                  <li key={goal.id} className="record">
                    <span className="stat-icon">
                      <Icon size={20} aria-hidden />
                    </span>
                    <span className="record-what">
                      <Link to={`/goals/${goal.id}`}>{goal.name}</Link>
                      <span className="sub">By {longDate(goal.target_date)}</span>
                    </span>
                    <span className="record-money">
                      <GoalChip goal={goal} />
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="hint">Save for a house, a trip or an emergency. Set an amount and a date, and see here if you are on track.</p>
          )
        }
      </Handoff>
    </section>
  );
}
