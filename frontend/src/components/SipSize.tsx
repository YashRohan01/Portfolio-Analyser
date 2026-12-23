import { useState } from "react";
import { type SizeBy, wholeOf } from "../lib/sipSize";
import { Choose } from "./Choose";
import { Field } from "./ui";

const WAYS = [
  { value: "amount", label: "Fixed amount", sub: "The same money each time" },
  { value: "quantity", label: "Fixed quantity", sub: "The same number of units each time" },
] as const;

const plain = (value: string | null | undefined) => (value ? String(Number(value)) : "");

type Start = { amount?: string | null; quantity?: string | null };

/** Whether a SIP buys for the same amount or the same quantity each time, and how much. */
export function useSipSize(start: Start, by: SizeBy) {
  const [chosen, setChosen] = useState<SizeBy>(by);
  const [typed, setTyped] = useState({ amount: plain(start.amount), quantity: plain(start.quantity) });
  const value = typed[chosen];

  /** `whole` is for what can't be bought in parts. */
  const fields = (whole: boolean, hint?: string) => {
    const nearest = wholeOf(Number(value));
    const isPart = whole && !!value && Number(value) !== nearest;
    const set = (next: string) => setTyped({ ...typed, [chosen]: next });
    return (
      <div className="field-row">
        <Field label="Each purchase is for">{(field) => <Choose {...field} value={chosen} choices={WAYS} onChange={setChosen} />}</Field>
        {chosen === "amount" ? (
          <Field label="Amount each time (₹)" hint={hint ?? (whole && "Buys as many whole units as it covers, never more")}>
            {(field) => (
              <input
                {...field}
                placeholder="e.g. 5000"
                type="number"
                inputMode="decimal"
                min="1"
                step="0.01"
                required
                value={value}
                onChange={(event) => set(event.target.value)}
              />
            )}
          </Field>
        ) : (
          <Field
            label="Units each time"
            hint={
              isPart && nearest > 0
                ? `Buys ${nearest}, because only whole units can be bought`
                : (hint ?? "Costs what they are worth that day")
            }
          >
            {(field) => (
              <input
                {...field}
                placeholder="e.g. 50"
                type="number"
                inputMode="decimal"
                min={whole ? "0.5" : "0.000001"}
                step="0.000001"
                required
                value={value}
                onChange={(event) => set(event.target.value)}
              />
            )}
          </Field>
        )}
      </div>
    );
  };

  return { by: chosen, amount: chosen === "amount" ? value : null, quantity: chosen === "quantity" ? value : null, fields };
}
