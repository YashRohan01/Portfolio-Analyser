import type { PriceAt } from "../api/stocks";
import type { PriceTime } from "../lib/priceTime";
import { Choose } from "./Choose";
import { Field } from "./ui";

const WAYS = [
  { value: "OPEN", label: "Opening price", sub: "When the market opens, at 9:15 am" },
  { value: "CLOSE", label: "Closing price", sub: "When it closes, at 3:30 pm" },
  { value: "CUSTOM", label: "Custom time", sub: "Pick the time, and change the price" },
] as const;

type Props = {
  value: PriceTime;
  onChange: (value: PriceTime) => void;
  hint?: string;
  /** A price can also be typed without saying when. */
  isTimeOptional?: boolean;
  /** For somebody who doesn't know when their orders run. */
  onFind?: () => void;
};

/** Which price of the day a stock or ETF is bought at. Always two fields wide, so nothing moves. */
export function PriceTimeFields({ value, onChange, hint, isTimeOptional, onFind }: Props) {
  const fields = (
    <div className="field-row">
      <Field label="Price at" hint={hint}>
        {(field) => (
          <Choose {...field} value={value.price_at} choices={WAYS} onChange={(price_at: PriceAt) => onChange({ ...value, price_at })} />
        )}
      </Field>
      {value.price_at === "CUSTOM" && (
        <Field label={isTimeOptional ? "Time (optional)" : "Time"} hint="Between 9:15 am and 3:30 pm">
          {(field) => (
            <input
              {...field}
              type="time"
              min="09:15"
              max="15:30"
              required={!isTimeOptional}
              value={value.price_time ?? ""}
              onChange={(event) => onChange({ ...value, price_time: event.target.value || null })}
            />
          )}
        </Field>
      )}
    </div>
  );
  if (!onFind) return fields;
  return (
    <>
      {fields}
      <p className="hint">
        Not sure when your orders run?{" "}
        <button type="button" className="text-button" onClick={onFind}>
          Find the time from past orders
        </button>
      </p>
    </>
  );
}
