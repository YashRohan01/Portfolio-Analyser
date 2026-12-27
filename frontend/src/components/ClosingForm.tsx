import { Form } from "./Form";
import { useState } from "react";
import { type Asset, assetsApi } from "../api/assets";
import { today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { Dialog, Field } from "./ui";
import { NumberInput } from "./NumberInput";

type Props = { asset: Asset; onClose: () => void };

/** Matured, or ended early: the day and the money that came back. */
export function ClosingForm({ asset, onClose }: Props) {
  return (
    <Dialog title={`Close ${asset.name}`} onClose={onClose}>
      <ClosingFields asset={asset} onClose={onClose} />
    </Dialog>
  );
}

/** The same without a dialog around it. */
export function ClosingFields({ asset, onClose }: Props) {
  const isOver = !!asset.maturity_date && asset.maturity_date <= today();
  const [date, setDate] = useState(isOver ? asset.maturity_date! : today());
  const [amount, setAmount] = useState(isOver && asset.maturity_value ? asset.maturity_value : "");
  const account = useAccountChoice({ start: asset.account_id ?? undefined });
  const save = useSave<void, void>(
    () => assetsApi.close(asset.id, { closed_on: date, amount, account_id: account.id }),
    onClose,
    "Asset closed",
  );
  return (
    <Form submit="Close asset" onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
      <div className="field-row">
        <Field label="Closed on">
          {(field) => (
            <input {...field} type="date" required max={today()} value={date} onChange={(event) => setDate(event.target.value)} />
          )}
        </Field>
        <Field label="Money received (₹)" hint="After any penalty or tax. Don't count interest already paid out">
          {(field) => (
            <NumberInput
              {...field}
              money
              placeholder="e.g. 52500"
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
    </Form>
  );
}
