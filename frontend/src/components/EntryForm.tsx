import { Form } from "./Form";
import { useState } from "react";
import { type Asset, type AssetKind, assetsApi, type Entry, type EntryKind, type Method } from "../api/assets";
import { rupeesExact, today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { Segments } from "./Segments";
import { Dialog, Field } from "./ui";

/** What each kind of entry is called for this asset. */
export function entryName(kind: EntryKind, method: Method): string {
  if (kind === "VALUE") return { UNITS: "New price", ACCOUNT: "Balance" }[method as string] ?? "New value";
  return { DEPOSIT: "Money in", WITHDRAW: "Money out", BUY: "Bought", SELL: "Sold", RATE: "New rate", INCOME: "Income" }[kind];
}

type Props = { asset: Asset; kind: AssetKind; existing?: Entry; onClose: () => void };

export function EntryForm({ asset, kind: type, existing, onClose }: Props) {
  const [kind, setKind] = useState<EntryKind>(existing?.kind ?? type.entry_kinds[0]);
  const [date, setDate] = useState(existing?.entry_date ?? today());
  const number = (value?: string | null) => (value ? String(Number(value)) : "");
  const [amount, setAmount] = useState(number(existing?.amount));
  const [quantity, setQuantity] = useState(number(existing?.quantity));
  const [price, setPrice] = useState(number(existing?.price));
  const [charges, setCharges] = useState(Number(existing?.charges) ? number(existing?.charges) : "");
  const [rate, setRate] = useState(number(existing?.rate));
  const [label, setLabel] = useState(existing?.label ?? type.labels[0] ?? "");
  const [monthly, setMonthly] = useState(existing?.monthly ?? false);
  const [until, setUntil] = useState(existing?.until ?? "");

  // Rates and values move no money, and the employer's share never was in an account of the user
  const isPaid = kind !== "RATE" && kind !== "VALUE" && !(kind === "DEPOSIT" && type.labels.indexOf(label) > 0);
  const fromSalary = type.labels.length > 0 && asset.account_id === null;
  const account = useAccountChoice({
    saved: existing ? (existing.account_id ?? asset.account_id) : undefined,
    start: fromSalary ? null : (asset.account_id ?? undefined),
    without: fromSalary ? "None, it was taken from my salary" : undefined,
  });
  const trade = kind === "BUY" || kind === "SELL";
  const perUnit = trade || (kind === "VALUE" && type.method === "UNITS");
  const repeats = kind === "DEPOSIT" || kind === "INCOME";
  const unit = type.unit ?? "unit";
  const save = useSave<void, void>(
    () =>
      assetsApi.saveEntry(asset.id, existing?.id ?? null, {
        kind,
        entry_date: date,
        amount: perUnit || kind === "RATE" ? null : amount,
        quantity: trade ? quantity : null,
        price: perUnit ? price : null,
        charges: (trade && charges) || "0",
        rate: kind === "RATE" ? rate : null,
        label: kind === "DEPOSIT" && type.labels.includes(label) ? label : null,
        monthly: repeats && monthly,
        until: repeats && monthly && until ? until : null,
        account_id: isPaid ? account.id : null,
      }),
    onClose,
    existing ? "Entry changed" : "Entry added",
  );
  const total = trade ? Number(quantity) * Number(price) + (kind === "BUY" ? 1 : -1) * Number(charges) : 0;
  const input = (value: string, set: (value: string) => void, step: string, example: string, required = true) => ({
    placeholder: `e.g. ${example}`,
    type: "number",
    inputMode: "decimal" as const,
    min: required ? step : "0",
    step,
    required,
    value,
    onChange: (event: { target: { value: string } }) => set(event.target.value),
  });

  return (
    <Dialog title={existing ? "Edit entry" : `Add to ${asset.name}`} onClose={onClose}>
      <Form submit="Save entry" onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
        <Segments
          label="Kind of entry"
          options={type.entry_kinds.map((item) => ({ value: item, label: entryName(item, type.method) }))}
          value={kind}
          onChange={setKind}
        />
        <div className="field-row">
          <Field label={kind === "RATE" ? "Applies from" : monthly && repeats ? "First month on" : "Date"}>
            {(field) => (
              <input {...field} type="date" required max={today()} value={date} onChange={(event) => setDate(event.target.value)} />
            )}
          </Field>
          {trade && (
            <Field label={`Quantity (${unit}s)`}>
              {(field) => <input {...field} {...input(quantity, setQuantity, "0.000001", "10")} />}
            </Field>
          )}
          {perUnit && (
            <Field label={`Price per ${unit} (₹)`}>{(field) => <input {...field} {...input(price, setPrice, "0.000001", "6500")} />}</Field>
          )}
          {trade && (
            <Field label="Charges (₹), optional">
              {(field) => <input {...field} {...input(charges, setCharges, "0.01", "20", false)} />}
            </Field>
          )}
          {kind === "RATE" && (
            <Field label="Interest rate (% a year)">
              {(field) => <input {...field} {...input(rate, setRate, "0.0001", "7.1")} max="100" />}
            </Field>
          )}
          {!perUnit && kind !== "RATE" && (
            <Field
              label={kind === "VALUE" ? "Total value (₹)" : "Amount (₹)"}
              hint={kind === "VALUE" && type.method === "ACCOUNT" ? "As your passbook or statement shows it" : undefined}
            >
              {(field) => <input {...field} {...input(amount, setAmount, "0.01", "5000")} />}
            </Field>
          )}
          {kind === "DEPOSIT" && type.labels.length > 0 && (
            <Field label="Whose share?">
              {(field) => (
                <select {...field} value={label} onChange={(event) => setLabel(event.target.value)}>
                  {type.labels.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              )}
            </Field>
          )}
          {repeats && monthly && (
            <Field label="Last month, optional" hint="Leave empty while it goes on">
              {(field) => <input {...field} type="date" min={date} value={until} onChange={(event) => setUntil(event.target.value)} />}
            </Field>
          )}
        </div>
        {isPaid && account.field(kind === "DEPOSIT" || kind === "BUY" ? "Paid from" : "Paid into", { date })}
        {repeats && (
          <label className="check">
            <input type="checkbox" checked={monthly} onChange={(event) => setMonthly(event.target.checked)} />
            Repeat every month
          </label>
        )}
        {total > 0 && (
          <p aria-live="polite">
            {kind === "BUY" ? "You paid" : "You received"} <strong>{rupeesExact(total)}</strong>
          </p>
        )}
      </Form>
    </Dialog>
  );
}
