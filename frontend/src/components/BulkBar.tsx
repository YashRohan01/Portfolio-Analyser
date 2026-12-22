import { type KeyboardEvent, useState } from "react";
import { Button, Field } from "./ui";

type Props = {
  count: number;
  onAmount: (amount: string) => void;
  /** Empty goes back to the published NAV. */
  onPrice: (price: string | null) => void;
  onSkip: () => void;
  onInclude: () => void;
  busy?: boolean;
};

/** Changes for all selected purchases at once. Always in place, so selecting a row moves nothing. */
export function BulkBar({ count, onAmount, onPrice, onSkip, onInclude, busy }: Props) {
  const [amount, setAmount] = useState("");
  const [price, setPrice] = useState("");
  const off = !count || !!busy;
  const applyAmount = () => {
    if (off || !(Number(amount) >= 1)) return;
    onAmount(amount);
    setAmount("");
  };
  const applyPrice = () => {
    if (off || (price && !(Number(price) > 0))) return;
    onPrice(price || null);
    setPrice("");
  };
  const onEnter = (apply: () => void) => (event: KeyboardEvent) => {
    if (event.key !== "Enter") return;
    event.preventDefault(); // not the whole form
    apply();
  };
  return (
    <div className="bulk" data-aside role="group" aria-label="Change selected purchases">
      <strong aria-live="polite">{count ? `${count} selected` : "Select purchases to change them together"}</strong>
      <span className="bulk-part">
        <Field label="New amount (₹)">
          {(field) => (
            <input
              {...field}
              placeholder="e.g. 5000"
              type="number"
              inputMode="decimal"
              min="1"
              step="0.01"
              disabled={off}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              onKeyDown={onEnter(applyAmount)}
            />
          )}
        </Field>
        <Button disabled={off || !(Number(amount) >= 1)} onClick={applyAmount}>
          Set amount
        </Button>
      </span>
      <span className="bulk-part">
        <Field label="New price (₹)">
          {(field) => (
            <input
              {...field}
              placeholder="e.g. 84.52"
              type="number"
              inputMode="decimal"
              min="0.000001"
              step="0.000001"
              disabled={off}
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              onKeyDown={onEnter(applyPrice)}
            />
          )}
        </Field>
        <Button disabled={off} onClick={applyPrice}>
          {price ? "Set price" : "Use that day's price"}
        </Button>
      </span>
      <Button disabled={off} onClick={onSkip}>
        Skip
      </Button>
      <Button disabled={off} onClick={onInclude}>
        Include
      </Button>
    </div>
  );
}
