import { useState } from "react";
import { Segments } from "./Segments";
import { today } from "../lib/format";
import { monthsBefore } from "../lib/range";
import { useDebounced } from "../lib/useDebounced";

export type PeriodKey = "THIS" | "LAST" | "3M" | "YEAR" | "CUSTOM";

const PERIODS = [
  { value: "THIS", label: "This month" },
  { value: "LAST", label: "Last month" },
  { value: "3M", label: "3 months" },
  { value: "YEAR", label: "This year" },
  { value: "CUSTOM", label: "Custom" },
] as const satisfies readonly { value: PeriodKey; label: string }[];

/** Whole months, because spending is easiest to compare month by month. */
export function periodDates(key: Exclude<PeriodKey, "CUSTOM">, now: string): { since: string; until: string } {
  const first = `${now.slice(0, 8)}01`;
  if (key === "LAST") {
    const since = monthsBefore(first, 1);
    const [year, month] = since.split("-").map(Number);
    return { since, until: `${since.slice(0, 8)}${new Date(year, month, 0).getDate()}` };
  }
  if (key === "3M") return { since: monthsBefore(first, 2), until: now };
  if (key === "YEAR") return { since: `${now.slice(0, 4)}-01-01`, until: now };
  return { since: first, until: now };
}

export function usePeriod() {
  const [key, setKey] = useState<PeriodKey>("THIS");
  const [own, setOwn] = useState(() => periodDates("THIS", today()));
  const settled = useDebounced(own); // a year is typed one digit at a time
  const isOwn = key === "CUSTOM";
  const isValid = !!settled.since && !!settled.until && settled.since <= settled.until;
  return {
    ...(isOwn ? settled : periodDates(key, today())),
    isValid: !isOwn || isValid,
    picker: (
      <div className="range">
        <Segments label="Period" options={PERIODS} value={key} onChange={setKey} />
        {isOwn && (
          <div className="range-dates">
            <input
              type="date"
              aria-label="From"
              max={own.until || today()}
              value={own.since}
              onChange={(event) => setOwn({ ...own, since: event.target.value })}
            />
            <span>to</span>
            <input
              type="date"
              aria-label="To"
              min={own.since || undefined}
              max={today()}
              value={own.until}
              onChange={(event) => setOwn({ ...own, until: event.target.value })}
            />
          </div>
        )}
        {isOwn && !isValid && (
          <p className="error-note" role="alert">
            Choose two dates, the earlier one first.
          </p>
        )}
      </div>
    ),
  };
}
