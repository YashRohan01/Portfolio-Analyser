import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { entriesApi } from "../api/entries";
import { useDebounced } from "../lib/useDebounced";
import { Combobox } from "./Combobox";

type Props = { value: string; onChange: (value: string) => void; hint?: string };

/** What the user wants to remember about a transaction. Notes from before that fit what is typed can be used again. */
export function NoteField({ value, onChange, hint }: Props) {
  const typed = value.trim().toLowerCase();
  const settled = useDebounced(typed);
  const past = useQuery({
    queryKey: ["notes", settled],
    queryFn: () => entriesApi.notes(settled),
    enabled: !!settled,
    placeholderData: keepPreviousData,
    staleTime: 0, // the note of the transaction before this one counts too
  });
  const words = typed.split(/\s+/);
  const fits = (note: string) => note.toLowerCase() !== typed && words.every((word) => note.toLowerCase().includes(word));
  return (
    <Combobox
      label="Note"
      hint={hint}
      example="e.g. Dinner with friends"
      sentence={200}
      text={value}
      onText={onChange}
      options={typed ? past.data?.filter((item) => fits(item.note)).map(({ note }) => ({ key: note, title: note })) : []}
      onPick={(note) => onChange(String(note))}
    />
  );
}
