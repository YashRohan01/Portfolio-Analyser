import { useState } from "react";
import type { IntervalUnit } from "../api/sips";
import { monthlyChoices, type Recurrence, repeatOnFor, UNITS } from "../lib/recurrence";
import { Button, Dialog } from "./ui";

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
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onDone({ ...draft, count: Number(count), times: Number(times) || value.times });
          onClose();
        }}
      >
        <select aria-label="Repeat" value={draft.unit} onChange={(event) => change({ unit: event.target.value as IntervalUnit })}>
          {Object.entries(UNITS).map(([key, item]) => (
            <option key={key} value={key}>
              {item.repeat}
            </option>
          ))}
        </select>
        <div className="every">
          <span>Every</span>
          <input
            aria-label={`Number of ${unit.many}`}
            type="number"
            inputMode="numeric"
            required
            min="1"
            max={unit.max}
            value={count}
            onChange={(event) => setCount(event.target.value)}
          />
          <span>{Number(count) === 1 ? unit.one : unit.many}</span>
        </div>
        {draft.unit === "MONTH" && (
          <fieldset aria-label="Day of the month">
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
          <select aria-label="Ends" value={draft.end} onChange={(event) => change({ end: event.target.value as Recurrence["end"] })}>
            <option value="never">Forever</option>
            <option value="date">Until a date</option>
            <option value="count">For a number of times</option>
          </select>
          {draft.end === "date" && (
            <input
              aria-label="End date"
              type="date"
              required
              min={start || undefined}
              value={draft.endDate}
              onChange={(event) => change({ endDate: event.target.value })}
            />
          )}
          {draft.end === "count" && (
            <input
              aria-label="Number of purchases"
              type="number"
              inputMode="numeric"
              required
              min="1"
              max="3000"
              value={times}
              onChange={(event) => setTimes(event.target.value)}
            />
          )}
        </div>
        <div className="actions dialog-foot">
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" kind="primary">
            OK
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
