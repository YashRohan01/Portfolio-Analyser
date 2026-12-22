import { useState } from "react";
import { type Asset, assetsApi } from "../api/assets";
import { today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { Button, Dialog, ErrorNote, Field } from "./ui";

/** Matured, or ended early: the day and the money that came back. */
export function ClosingForm({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const isOver = !!asset.maturity_date && asset.maturity_date <= today();
  const [date, setDate] = useState(isOver ? asset.maturity_date! : today());
  const [amount, setAmount] = useState(isOver && asset.maturity_value ? asset.maturity_value : "");
  const account = useAccountChoice({ start: asset.account_id ?? undefined });
  const save = useSave<void, void>(() => assetsApi.close(asset.id, { closed_on: date, amount, account_id: account.id }), onClose, "Asset closed");
  return (
    <Dialog title={`Close ${asset.name}`} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <div className="field-row">
          <Field label="Closed on">
            {(field) => (
              <input {...field} type="date" required max={today()} value={date} onChange={(event) => setDate(event.target.value)} />
            )}
          </Field>
          <Field label="Money received (₹)" hint="After any penalty or tax. Don't count interest already paid out">
            {(field) => (
              <input
                {...field}
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                required
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            )}
          </Field>
        </div>
        {account.field("Paid into", { date })}
        <ErrorNote error={save.error} />
        <Button type="submit" kind="primary" disabled={save.isPending}>
          Close asset
        </Button>
      </form>
    </Dialog>
  );
}
