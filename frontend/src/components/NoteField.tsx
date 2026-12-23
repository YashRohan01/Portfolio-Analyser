import { Field } from "./ui";

type Props = { value: string; onChange: (value: string) => void; hint?: string };

/** What the user wants to remember about a transaction. */
export function NoteField({ value, onChange, hint }: Props) {
  return (
    <Field label="Note" hint={hint}>
      {(field) => (
        <input
          {...field}
          type="text"
          placeholder="e.g. Dinner with friends"
          maxLength={200}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}
