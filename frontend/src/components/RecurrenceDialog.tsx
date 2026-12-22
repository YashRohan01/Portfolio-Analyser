import { useState } from "react";
import type { IntervalUnit } from "../api/sips";
import { monthlyChoices, type Recurrence, repeatOnFor, UNITS } from "../lib/recurrence";
import { Form } from "./Form";
import { Dialog, Field } from "./ui";

type Props = { value: Recurrence; start: string; onDone: (value: Recurrence) => void; onClose: () => void };

/** How often a SIP repeats and when it ends. Nothing changes until OK. */
export function RecurrenceDialog({ value, start, onDone, onClose }: Props) {
  const [draft, setDraft] = useState({ ...value, repeatOn: repeatOnFor(value, start) });
  const [count, setCount] = useState(String(value.count));
  const [times, setTimes] = useState(String(value.times));
  const change = (part: Partial<Recurrence>) => setDraft({ ...draft, ...part });
  const unit = UNITS[draft.unit];
  return (
    <Dialog title="Set recurrence" onClose={onClose} narrow>
      <Form
        submit="Set recurrence"
        onSubmit={() => {
          onDone({ ...draft, count: Number(count), times: Number(times) || value.times });
          onClose();
        }}
      >
        <div className="field-row">
          <Field label="Repeat">
            {(field) => (
              <select {...field} value={draft.unit} onChange={(event) => change({ unit: event.target.value as IntervalUnit })}>
                {Object.entries(UNITS).map(([key, item]) => (
                  <option key={key} value={key}>
                    {item.repeat}
                  </option>
                ))}
              </select>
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
            {!start && <p className="hint">Pick the first purchase date to repeat on a weekday.</p>}
          </fieldset>
        )}
        <div className="field-row">
          <Field label="Ends">
            {(field) => (
              <select {...field} value={draft.end} onChange={(event) => change({ end: event.target.value as Recurrence["end"] })}>
                <option value="never">Never, until you stop it</option>
                <option value="date">On a date</option>
                <option value="count">After a number of purchases</option>
              </select>
            )}
          </Field>
          {draft.end === "date" && (
            <Field label="End date">
              {(field) => (
                <input
                  {...field}
                  type="date"
                  required
                  min={start || undefined}
                  value={draft.endDate}
                  onChange={(event) => change({ endDate: event.target.value })}
                />
              )}
            </Field>
          )}
          {draft.end === "count" && (
            <Field label="Number of purchases">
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
      </Form>
    </Dialog>
  );
}
