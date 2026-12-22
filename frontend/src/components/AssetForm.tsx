import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type Asset, type AssetField, type AssetKind, assetsApi, type Values } from "../api/assets";
import { today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { AssetTypePicker } from "./AssetTypePicker";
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
  const save = useSave<void, unknown>(
    () => (existing ? assetsApi.change(existing.id, values, account.id) : assetsApi.add(kind.key, values, account.id)),
    onClose,
    existing ? "Changes saved" : `${kind.name} added`,
  );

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
  const more = fields.filter((field) => !isMain(field));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate();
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
      {inputs(fields.filter(isMain))}
      {account.field(fromSalary ? "Your share is paid from" : "Paid from", { hint: "Interest and sales go into it too", date: values.start_date ?? undefined })}
      {more.length > 0 && (
        <details>
          <summary>More details (optional)</summary>
          {inputs(more)}
        </details>
      )}
      <ErrorNote error={save.error} />
      <Button type="submit" kind="primary" disabled={save.isPending}>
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
