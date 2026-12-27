import { Field } from "./ui";

type Props = { value: string; onChange: (value: string) => void; hint?: string };

/** Only for a fund's SIP that began before August 2009. */
export function EntryLoadField({ value, onChange, hint = "" }: Props) {
  return (
    <Field
      label="Entry load (%)"
      hint={`A fee funds took from SIPs begun before August 2009, on every purchase until April 2019. Mostly 2.25%, or 0 for none.${hint}`}
    >
      {(field) => (
        <input
          {...field}
          type="number"
          inputMode="decimal"
          min="0"
          max="9.99"
          step="0.0001"
          placeholder="e.g. 2.25"
          required
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}
