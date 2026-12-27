import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type ExpectedReturns as Rates, goalsApi } from "../api/goals";
import { RETURN_KINDS } from "../lib/goals";
import { useSave } from "../lib/useSave";
import { Form } from "./Form";
import { Button, Dialog, ErrorNote, Field, Loading } from "./ui";

export const useReturns = () => useQuery({ queryKey: ["goals", "returns"], queryFn: goalsApi.returns });

/** What each kind of investment is expected to bring. Every estimate for the goals uses it. */
export function ExpectedReturns({ onClose }: { onClose: () => void }) {
  const rates = useReturns();
  return (
    <Dialog title="Expected returns" onClose={onClose}>
      <ErrorNote error={rates.error} />
      {rates.isPending && <Loading what="your expected returns" />}
      {rates.data && <Fields rates={rates.data} onClose={onClose} />}
    </Dialog>
  );
}

const valuesOf = (rates: Rates) =>
  Object.fromEntries(RETURN_KINDS.map(({ key }) => [key, String(Number(rates[key]))])) as Record<
    (typeof RETURN_KINDS)[number]["key"],
    string
  >;

function Fields({ rates, onClose }: { rates: Rates; onClose: () => void }) {
  const [values, setValues] = useState(() => valuesOf(rates));
  const save = useSave(() => goalsApi.setReturns(values), onClose, "Expected returns saved");
  const usual = () =>
    setValues(Object.fromEntries(RETURN_KINDS.map(({ key, value }) => [key, String(rates.usual[value])])) as typeof values);
  return (
    <Form
      submit="Save returns"
      onSubmit={() => save.mutate(undefined)}
      busy={save.isPending}
      error={save.error}
      aside={<Button onClick={usual}>Use Kosh's values</Button>}
    >
      <p className="hint">
        These are your assumptions, not a promise. Deposits, PPF and similar accounts use their own interest rate instead.
      </p>
      {RETURN_KINDS.map(({ key, value, label }) => (
        <Field key={key} label={`${label} (% a year)`} hint={`The range goes ${rates.spread[value]} points lower and higher`}>
          {(field) => (
            <input
              {...field}
              type="number"
              inputMode="decimal"
              placeholder={`e.g. ${rates.usual[value]}`}
              min="0"
              max="30"
              step="0.01"
              required
              value={values[key]}
              onChange={(event) => setValues({ ...values, [key]: event.target.value })}
            />
          )}
        </Field>
      ))}
    </Form>
  );
}
