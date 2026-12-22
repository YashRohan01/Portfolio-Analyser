import { useState } from "react";
import { type Entry, entriesApi } from "../api/entries";
import { longDate, rupeesExact } from "../lib/format";
import { useSave } from "../lib/useSave";
import { MoneyForm } from "./MoneyForm";
import { RowActions } from "./RowActions";
import { Table } from "./Table";
import { ErrorNote } from "./ui";

export function entryTitle(entry: Entry): string {
  if (entry.kind === "TRANSFER") return `To ${entry.to_account_name}`;
  if (entry.kind === "CORRECTION") return "Balance correction";
  return entry.payee ?? entry.note ?? (entry.kind === "INCOME" ? "Income" : "Expense");
}

/** Editing and deleting one transaction, wherever it is listed. */
export function useEntryActions() {
  const [editing, setEditing] = useState<Entry | null>(null);
  const remove = useSave(entriesApi.remove, undefined, "Transaction deleted");
  return {
    edit: setEditing,
    actions: (entry: Entry) => (
      <RowActions
        of={`${entryTitle(entry)}, ${longDate(entry.entry_date)}`}
        onEdit={entry.kind === "CORRECTION" ? undefined : () => setEditing(entry)}
        onDelete={() => remove.mutate(entry.id)}
        busy={remove.isPending}
      />
    ),
    form: (
      <>
        <ErrorNote error={remove.error} />
        {editing && <MoneyForm existing={editing} onClose={() => setEditing(null)} />}
      </>
    ),
  };
}

const NAMES = { TRANSFER: "Transfer", CORRECTION: "Correction" };

export function MoneyTable({ items }: { items: Entry[] }) {
  const { edit, actions, form } = useEntryActions();
  return (
    <>
      {form}
      <Table
        size="medium"
        rows={items}
        rowKey={(item) => item.id}
        columns={[
          {
            label: "Payee",
            bare: true,
            cell: (item) => (
              <>
                {entryTitle(item)}
                {item.note && item.payee && <span className="sub">{item.note}</span>}
              </>
            ),
          },
          { label: "Date", cell: (item) => longDate(item.entry_date) },
          {
            label: "Category",
            cell: (item) => {
              if (item.kind === "TRANSFER" || item.kind === "CORRECTION") return <span className="chip">{NAMES[item.kind]}</span>;
              if (item.category_name) return item.category_name;
              return (
                <button type="button" className="text-button" onClick={() => edit(item)}>
                  Choose a category
                </button>
              );
            },
          },
          { label: "Account", cell: (item) => item.account_name },
          {
            label: "Amount",
            kind: "number",
            tone: (item) => (item.kind === "INCOME" ? "up" : ""),
            cell: (item) => `${item.kind === "INCOME" ? "+" : ""}${rupeesExact(item.amount)}`,
          },
          { label: "Actions", kind: "actions", cell: actions },
        ]}
      />
    </>
  );
}
