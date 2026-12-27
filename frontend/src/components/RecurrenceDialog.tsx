import { useState } from "react";
import type { IntervalUnit } from "../api/sips";
import { monthlyChoices, type Recurrence, repeatOnFor, UNITS, WEEKDAYS, weekdayOf } from "../lib/recurrence";
import { Form } from "./Form";
import { Choose } from "./Choose";
import { Dialog, Field } from "./ui";

type Props = {
  value: Recurrence;
  start: string;
  /** What repeats. */
  of?: "purchase" | "payment";
  onDone: (value: Recurrence) => void;
  onClose: () => void;
  /** Where the end is asked for somewhere else. */
  withoutEnd?: boolean;
  /** It already runs, so it can also end before the next one, even in the past. */
  canEndEarlier?: boolean;
};

const endings = (of: string): { value: Recurrence["end"]; label: string }[] => [
  { value: "never", label: "Never, until you stop it" },
  { value: "date", label: "On a date" },
  { value: "count", label: `After a number of ${of}s` },
];

/** How often something repeats and when it ends. Nothing changes until OK. */
export function RecurrenceDialog({ value, start, of = "purchase", onDone, onClose, withoutEnd, canEndEarlier }: Props) {
  const [draft, setDraft] = useState({ ...value, repeatOn: repeatOnFor(value, start) });
  const [count, setCount] = useState(String(value.count));
  const [times, setTimes] = useState(String(value.times));
  const change = (part: Partial<Recurrence>) => setDraft({ ...draft, ...part });
  const unit = UNITS[draft.unit];
  const weekday = weekdayOf(draft, start) ?? 1;
  return (
    <Dialog title="Set recurrence" onClose={onClose} narrow>
      <Form
        submit="Set recurrence"
        onSubmit={() => {
          onDone({ ...draft, weekday: draft.unit === "WEEK" ? weekday : null, count: Number(count), times: Number(times) || value.times });
          onClose();
        }}
      >
        <div className="field-row">
          <Field label="Repeat">
            {(field) => (
              <Choose
                {...field}
                value={draft.unit}
                choices={Object.entries(UNITS).map(([key, item]) => ({ value: key as IntervalUnit, label: item.repeat }))}
                onChange={(unit) => change({ unit })}
              />
            )}
          </Field>
          <Field label={`Every how many ${unit.many}`}>
            {(field) => (
              <input
                {...field}
                placeholder="e.g. 2"
                type="number"
                inputMode="numeric"
                required
                min="1"
                max={unit.max}
                step="1"
                value={count}
                onChange={(event) => setCount(event.target.value)}
              />
            )}
          </Field>
        </div>
        {draft.unit === "WEEK" && (
          <Field label="Day of the week" hint={of === "purchase" ? "On a market holiday it buys on the next working day" : undefined}>
            {(field) => (
              <Choose {...field} value={String(weekday)} choices={WEEKDAYS} onChange={(value) => change({ weekday: Number(value) })} />
            )}
          </Field>
        )}
        {draft.unit === "MONTH" && (
          <fieldset>
            <legend>Day of the month</legend>
            {monthlyChoices(start).map((choice) => (
              <label className="choice" key={choice.value}>
                <input
                  type="radio"
                  name="repeat-on"
                  checked={draft.repeatOn === choice.value}
                  onChange={() => change({ repeatOn: choice.value })}
                />
                {choice.label}
              </label>
            ))}
            {!start && <p className="hint">Pick the first {of} date to repeat on a weekday.</p>}
          </fieldset>
        )}
        {!withoutEnd && (
          <div className="field-row">
            <Field label="Ends">
              {(field) => <Choose {...field} value={draft.end} choices={endings(of)} onChange={(end) => change({ end })} />}
            </Field>
            {draft.end === "date" && (
              <Field label="End date">
                {(field) => (
                  <input
                    {...field}
                    type="date"
                    required
                    min={canEndEarlier ? undefined : start || undefined}
                    value={draft.endDate}
                    onChange={(event) => change({ endDate: event.target.value })}
                  />
                )}
              </Field>
            )}
            {draft.end === "count" && (
              <Field label={`Number of ${of}s`}>
                {(field) => (
                  <input
                    {...field}
                    placeholder="e.g. 12"
                    type="number"
                    inputMode="numeric"
                    required
                    min="1"
                    max="3000"
                    step="1"
                    value={times}
                    onChange={(event) => setTimes(event.target.value)}
                  />
                )}
              </Field>
            )}
          </div>
        )}
      </Form>
    </Dialog>
  );
}
