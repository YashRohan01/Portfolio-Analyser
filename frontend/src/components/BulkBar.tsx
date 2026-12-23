import { type KeyboardEvent, useState } from "react";
import type { SizeBy } from "../lib/sipSize";
import { Button, Field } from "./ui";

type Props = {
  /** What each purchase of this SIP is for. */
  by: SizeBy;
  count: number;
  onSize: (value: string) => void;
  /** Empty goes back to the published NAV. */
  onPrice: (price: string | null) => void;
  onSkip: () => void;
  onInclude: () => void;
  busy?: boolean;
};

/** Changes for all selected purchases at once. Always in place, so selecting a row moves nothing. */
export function BulkBar({ by, count, onSize, onPrice, onSkip, onInclude, busy }: Props) {
  const [size, setSize] = useState("");
  const [price, setPrice] = useState("");
  const off = !count || !!busy;
  const isAmount = by === "amount";
  const fits = isAmount ? Number(size) >= 1 : Number(size) > 0;
  const applySize = () => {
    if (off || !fits) return;
    onSize(size);
    setSize("");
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
        <Field label={isAmount ? "New amount (₹)" : "New quantity"}>
          {(field) => (
            <input
              {...field}
              placeholder={isAmount ? "e.g. 5000" : "e.g. 50"}
              type="number"
              inputMode="decimal"
              min={isAmount ? "1" : "0.000001"}
              step={isAmount ? "0.01" : "0.000001"}
              disabled={off}
              value={size}
              onChange={(event) => setSize(event.target.value)}
              onKeyDown={onEnter(applySize)}
            />
          )}
        </Field>
        <Button disabled={off || !fits} onClick={applySize}>
          {isAmount ? "Set amount" : "Set quantity"}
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
