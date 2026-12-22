import { useState } from "react";
import { today } from "../lib/format";
import { type RangeKey, RANGES, sinceDate } from "../lib/range";
import { useDebounced } from "../lib/useDebounced";
import { Segments } from "./Segments";
import { Field } from "./ui";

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
            <Field label="From">
              {(field) => (
                <input
                  {...field}
                  type="date"
                  max={dates.to || today()}
                  value={dates.from}
                  onChange={(event) => setDates({ ...dates, from: event.target.value })}
                />
              )}
            </Field>
            <Field label="To">
              {(field) => (
                <input
                  {...field}
                  type="date"
                  min={dates.from || undefined}
                  max={today()}
                  value={dates.to}
                  onChange={(event) => setDates({ ...dates, to: event.target.value })}
                />
              )}
            </Field>
          </div>
        )}
      </div>
    ),
  };
}
