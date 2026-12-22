import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type Asset, type AssetField, type AssetKind, assetsApi, type Estimate, type Values } from "../api/assets";
import { today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { AssetTypePicker } from "./AssetTypePicker";
import { ConfirmFigures, hasReceipt, RECEIPT, ReceiptFields } from "./ReceiptFields";
import { Button, Dialog, ErrorNote, Field, Loading } from "./ui";

export const useAssetTypes = () => useQuery({ queryKey: ["asset-types"], queryFn: assetsApi.types, staleTime: Infinity });

/** The official rate on a day, or null if the type has none that old. */
export function officialRate(kind: AssetKind, day: string): string | null {
  const found = kind.rates.filter((item) => item.since <= day).at(-1);
  return found ? String(Number(found.rate)) : null;
}

const isMain = (field: AssetField) => field.required || field.opening || field.kind === "choice" || field.name === "maturity_date";

type Props = { existing?: Asset; onClose: () => void; top?: ReactNode };

export function AssetForm({ existing, onClose, top }: Props) {
  const types = useAssetTypes();
  const [key, setKey] = useState(existing?.type ?? "");
  const kind = types.data?.find((item) => item.key === key);
  return (
    <Dialog title={existing ? `Edit ${existing.name}` : "Add transaction"} onClose={onClose} steady>
      <div className="stack">
        {top}
        <ErrorNote error={types.error} />
        {types.isPending && <Loading what="the list" />}
        {types.data && !kind && <AssetTypePicker types={types.data.filter((item) => !item.retired)} onPick={setKey} />}
        {kind && <Questions key={key} kind={kind} existing={existing} onClose={onClose} onBack={() => setKey("")} />}
      </div>
    </Dialog>
  );
}

function Questions({ kind, existing, onClose, onBack }: { kind: AssetKind; existing?: Asset; onClose: () => void; onBack: () => void }) {
  const fields = kind.fields.filter((field) => !existing || !field.opening);
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(fields.map((field) => [field.name, existing ? (existing.values[field.name] ?? null) : field.default])),
  );
  const [ownRate, setOwnRate] = useState(!!existing);
  const fromSalary = kind.labels.length > 0;
  const account = useAccountChoice({
    saved: existing?.account_id,
    start: fromSalary ? null : undefined,
    without: fromSalary ? "Taken from my salary before I get it" : undefined,
  });
  const [doubt, setDoubt] = useState<Estimate | null>(null);
  const save = useSave<Values, unknown>(
    (answers) => (existing ? assetsApi.change(existing.id, answers, account.id) : assetsApi.add(kind.key, answers, account.id)),
    onClose,
    existing ? "Changes saved" : `${kind.name} added`,
  );

  /** Figures of the user's own that are far off are shown once more before they are used. */
  const check = useMutation({
    mutationFn: () => assetsApi.estimate(kind.key, values),
    onSuccess: (estimate) => (estimate.current_differs || estimate.maturity_differs ? setDoubt(estimate) : save.mutate(values)),
  });
  const withReceipt = hasReceipt(kind);
  const hasOwn = withReceipt && (values.payout ?? "0") === "0" && !!(values.current_amount || values.maturity_amount);
  const busy = check.isPending || save.isPending;

  function answer(name: string, value: string) {
    if (name === "rate") setOwnRate(true);
    const next = { ...values, [name]: value || null };
    if (name === "start_date" && !ownRate && value && "rate" in values) next.rate = officialRate(kind, value) ?? next.rate;
    setValues(next);
  }

  const inputs = (list: AssetField[]) => (
    <div className="field-row">
      {list.map((field) => (
        <Question key={field.name} field={field} value={values[field.name] ?? ""} onChange={(value) => answer(field.name, value)} />
      ))}
    </div>
  );
  const asked = fields.filter((field) => !RECEIPT.includes(field.name));
  const more = asked.filter((field) => !isMain(field));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (hasOwn) check.mutate();
        else save.mutate(values);
      }}
    >
      <div className="field">
        <span className="field-label">Type</span>
        <div className="picked">
          <span>
            {kind.name} <span className="sub">{kind.about}</span>
          </span>
          {!existing && (
            <Button kind="quiet" onClick={onBack}>
              Change
            </Button>
          )}
        </div>
      </div>
      {inputs(asked.filter(isMain))}
      {withReceipt && <ReceiptFields kind={kind} values={values} onChange={(change) => setValues({ ...values, ...change })} />}
      {account.field(fromSalary ? "Your share is paid from" : "Paid from", { hint: "Interest and sales go into it too", date: values.start_date ?? undefined })}
      {more.length > 0 && (
        <details>
          <summary>More details (optional)</summary>
          {inputs(more)}
        </details>
      )}
      <ErrorNote error={check.error ?? save.error} />
      {doubt && (
        <ConfirmFigures
          estimate={doubt}
          values={values}
          busy={busy}
          onMine={() => {
            setDoubt(null);
            save.mutate(values);
          }}
          onCalculated={() => {
            const answers = { ...values };
            if (doubt.current_differs) answers.current_amount = answers.current_on = null;
            if (doubt.maturity_differs) answers.maturity_amount = null;
            setValues(answers);
            setDoubt(null);
            save.mutate(answers);
          }}
          onClose={() => setDoubt(null)}
        />
      )}
      <Button type="submit" kind="primary" disabled={busy}>
        {existing ? "Save changes" : "Save asset"}
      </Button>
    </form>
  );
}

const STEPS: Partial<Record<AssetField["kind"], string>> = { money: "0.01", price: "0.000001", quantity: "0.000001", percent: "0.0001" };

function Question({ field, value, onChange }: { field: AssetField; value: string; onChange: (value: string) => void }) {
  const step = STEPS[field.kind];
  const optional = !field.required && field.kind !== "choice" && isMain(field);
  return (
    <Field label={optional ? `${field.label}, optional` : field.label} hint={field.hint}>
      {(props) => {
        const shared = { ...props, value, required: field.required };
        if (field.kind === "choice") {
          return (
            <select {...shared} onChange={(event) => onChange(event.target.value)}>
              {field.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          );
        }
        if (field.kind === "date" || field.kind === "past_date") {
          return (
            <input
              {...shared}
              type="date"
              max={field.kind === "past_date" ? today() : undefined}
              onChange={(event) => onChange(event.target.value)}
            />
          );
        }
        if (step) {
          return (
            <input
              {...shared}
              type="number"
              inputMode="decimal"
              min={field.required && field.kind !== "percent" ? step : "0"}
              max={field.kind === "percent" ? "100" : undefined}
              step={step}
              onChange={(event) => onChange(event.target.value)}
            />
          );
        }
        return <input {...shared} type="text" maxLength={500} onChange={(event) => onChange(event.target.value)} />;
      }}
    </Field>
  );
}
