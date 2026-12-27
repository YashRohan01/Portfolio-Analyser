import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type AssetKind, assetsApi, type Estimate, type Values } from "../api/assets";
import { longDate, rupeesExact, today } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { Button, Dialog, Field } from "./ui";
import { NumberInput } from "./NumberInput";

/** These are asked by `ReceiptFields` and not with the other questions. */
export const RECEIPT = ["current_amount", "current_on", "maturity_amount"];

export const hasReceipt = (kind: AssetKind) => kind.fields.some((field) => field.name === "maturity_amount");

/** Everything the calculation needs is there. A payout deposit gives back what was put in, so there is nothing to compare. */
const isReady = (kind: AssetKind, values: Values) =>
  kind.fields.every((field) => !field.required || values[field.name]) && (values.payout ?? "0") === "0";

type Props = { kind: AssetKind; values: Values; onChange: (change: Values) => void };

/** The amount so far and at maturity. Both are filled in by the calculation until the user types their own. */
export function ReceiptFields({ kind, values, onChange }: Props) {
  const settled = useDebounced(values);
  const ready = isReady(kind, settled);
  const estimate = useQuery({
    queryKey: ["estimate", kind.key, settled],
    queryFn: () => assetsApi.estimate(kind.key, settled),
    enabled: ready,
    placeholderData: keepPreviousData,
    retry: false,
  });
  if (!isReady(kind, values)) {
    return (values.payout ?? "0") === "0" ? (
      <p className="hint">The amount so far and at maturity are worked out once the rest is filled in. You can change both.</p>
    ) : null;
  }
  const { data } = estimate;
  const own = (name: "current_amount" | "maturity_amount") => values[name] !== null && values[name] !== undefined;
  const box = (name: "current_amount" | "maturity_amount", label: string, calculated: string | undefined, change: Values) => (
    <Field
      label={label}
      hint={
        own(name) ? (
          <>
            Worked out: {rupeesExact(calculated)}.{" "}
            <button type="button" className="text-button" onClick={() => onChange(change)}>
              Use that
            </button>
          </>
        ) : (
          "Worked out for you. Change it if your receipt says something else"
        )
      }
    >
      {(field) => (
        <NumberInput
          {...field}
          money
          placeholder="e.g. 52500"
          min="0.01"
          step="0.01"
          value={own(name) ? values[name]! : (data?.[name] ?? "")}
          onChange={(event) => onChange(event.target.value ? { [name]: event.target.value } : change)}
        />
      )}
    </Field>
  );
  return (
    <div className="stack">
      <div className="field-row">
        {box("current_amount", "Amount so far (₹)", data?.calculated_current, { current_amount: null, current_on: null })}
        {own("current_amount") && (
          <Field label="Amount so far is of">
            {(field) => (
              <input
                {...field}
                type="date"
                required
                min={values.start_date ?? undefined}
                max={today()}
                value={values.current_on ?? today()}
                onChange={(event) => onChange({ current_on: event.target.value || null })}
              />
            )}
          </Field>
        )}
        {box("maturity_amount", "Maturity amount (₹)", data?.calculated_maturity, { maturity_amount: null })}
      </div>
      {data && <p className="hint">{data.rules}</p>}
    </div>
  );
}

type ConfirmProps = {
  estimate: Estimate;
  values: Values;
  busy: boolean;
  onMine: () => void;
  onCalculated: () => void;
  onClose: () => void;
};

/** Asked before saving figures that are far from what the calculation gives. */
export function ConfirmFigures({ estimate, values, busy, onMine, onCalculated, onClose }: ConfirmProps) {
  const rows = [
    estimate.current_differs && {
      name: `Amount on ${longDate(estimate.on)}`,
      mine: values.current_amount,
      calculated: estimate.calculated_current,
    },
    estimate.maturity_differs && { name: "Maturity amount", mine: values.maturity_amount, calculated: estimate.calculated_maturity },
  ].filter((row) => row !== false);
  return (
    <Dialog title="Check these amounts" onClose={onClose}>
      <div className="stack">
        <p>What you typed is quite different from what the rate and the dates give.</p>
        {rows.map((row) => (
          <section key={row.name}>
            <h3>{row.name}</h3>
            <dl className="facts">
              <div>
                <dt>You typed</dt>
                <dd>{rupeesExact(row.mine)}</dd>
              </div>
              <div>
                <dt>Worked out</dt>
                <dd>{rupeesExact(row.calculated)}</dd>
              </div>
            </dl>
          </section>
        ))}
        <p className="hint">If you keep yours, every value, gain and graph of this deposit is worked out from it.</p>
        <div className="actions">
          <Button kind="primary" disabled={busy} onClick={onMine}>
            Keep mine
          </Button>
          <Button disabled={busy} onClick={onCalculated}>
            Use the worked out ones
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
