import type { TradeFigures } from "../api/trades";
import { today, writtenDate } from "../lib/format";
import type { Trade } from "../lib/trades";
import { NumberInput } from "./NumberInput";
import { useEffect, useState } from "react";

/** A past date in words. It turns into the usual date field while it is being changed. */
export function WrittenDate({ label, value, onChange }: { label: string; value: string; onChange: (date: string) => void }) {
  return (
    <span className="written-date">
      <input type="date" max={today()} aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
      <span aria-hidden>{writtenDate(value)}</span>
    </span>
  );
}

type NumberCellProps = {
  label: string;
  value: string;
  placeholder?: string;
  money?: boolean;
  min?: number;
  /** Called when the field is left or Enter is pressed. Null when it was emptied. */
  onCommit: (value: string | null) => void;
};

/** A number that is only taken over once it is finished, so half-typed figures don't change the other fields. */
export function NumberCell({ label, value, placeholder, money, min = 0.000001, onCommit }: NumberCellProps) {
  const shown = value === "" ? "" : String(Number(value));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    if (text === shown) return;
    if (text === "" || Number(text) < min) {
      setText(shown);
      onCommit(null);
    } else onCommit(text);
  };
  return (
    <NumberInput
      className="code number-cell"
      money={money}
      step="any"
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        commit();
      }}
    />
  );
}

type Props = { trade: Trade; figures: TradeFigures | undefined; onChange: (change: Partial<Trade>) => void };

const nameOf = (trade: Trade) => `${trade.kind === "BUY" ? "purchase" : "sale"} on ${writtenDate(trade.date)}`;

export function TradeAmount({ trade, figures, onChange }: Props) {
  return (
    <NumberCell
      label={`Amount of the ${nameOf(trade)}`}
      money
      value={trade.amount ?? figures?.amount ?? ""}
      placeholder="Amount"
      min={0.01}
      onCommit={(amount) => onChange({ amount, units: null, everything: false })}
    />
  );
}

export function TradePrice({ trade, figures, onChange }: Props) {
  return (
    <NumberCell
      label={`Price of the ${nameOf(trade)}`}
      money
      value={trade.nav ?? figures?.nav ?? ""}
      placeholder="Price that day"
      onCommit={(nav) => onChange({ nav })}
    />
  );
}

/** Typed units go with the price, unless an amount was typed too, as on a statement. */
export function TradeUnits({ trade, figures, onChange }: Props) {
  return (
    <NumberCell
      label={`Units of the ${nameOf(trade)}`}
      value={trade.units ?? figures?.units ?? ""}
      placeholder="Worked out"
      onCommit={(units) => onChange({ units, everything: false })}
    />
  );
}

/** What to know about a trade, below its date. */
export function tradeNote(trade: Trade, figures: TradeFigures | undefined): string {
  const what = trade.kind === "BUY" ? "Bought" : trade.everything ? "Sold, all of it" : "Sold";
  if (figures?.note) return `${what}. ${figures.note}`;
  if (!trade.nav && figures?.nav_date && figures.nav_date !== trade.date) return `${what} at the price of ${writtenDate(figures.nav_date)}`;
  return what;
}
