import { dueText } from "../lib/due";
import { longDate } from "../lib/format";

/** A payment date, with a plain warning when it is close. */
export function DueDate({ date, verb }: { date: string | null; verb?: string }) {
  const soon = date && dueText(date, verb);
  return (
    <span className="due">
      {longDate(date)}
      {soon && <span className="chip chip-wait">{soon}</span>}
    </span>
  );
}
