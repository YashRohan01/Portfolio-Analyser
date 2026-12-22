import { useState } from "react";
import { today } from "../lib/format";
import { type RangeKey, RANGES, sinceDate } from "../lib/range";
import { useDebounced } from "../lib/useDebounced";
import { Segments } from "./Segments";

type Dates = { from: string; to: string };

/** The period of a graph: one of the usual ones, or any two dates. */
export function useRange(start: RangeKey = "ALL") {
  const [key, setKey] = useState<RangeKey>(start);
  const [dates, setDates] = useState<Dates>({ from: "", to: "" });
  const settled = useDebounced(dates); // a year is typed one digit at a time
  const isOwn = key === "CUSTOM";
  const isValid = !settled.from || !settled.to || settled.from <= settled.to;
  return {
    since: isOwn ? (isValid && settled.from) || undefined : sinceDate(key),
    until: isOwn ? (isValid && settled.to) || undefined : undefined,
    picker: (
      <div className="range">
        <Segments label="Period" options={RANGES} value={key} onChange={setKey} />
        {isOwn && (
          <div className="range-dates">
            <input
              type="date"
              aria-label="From"
              max={dates.to || today()}
              value={dates.from}
              onChange={(event) => setDates({ ...dates, from: event.target.value })}
            />
            <span>to</span>
            <input
              type="date"
              aria-label="To"
              min={dates.from || undefined}
              max={today()}
              value={dates.to}
              onChange={(event) => setDates({ ...dates, to: event.target.value })}
            />
          </div>
        )}
        {isOwn && !isValid && (
          <p className="error-note" role="alert">
            The first date has to be before the second.
          </p>
        )}
      </div>
    ),
  };
}
