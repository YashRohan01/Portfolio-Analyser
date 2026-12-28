import { useState } from "react";
import type { Category, PaymentKind } from "../api/categories";
import type { Id } from "../api/client";
import { type Entry, entriesApi } from "../api/entries";
import { longDate, rupeesExact, timeOfDay } from "../lib/format";
import { useSave } from "../lib/useSave";
import { AccountName } from "./AccountCards";
import { CategoryMark, CategoryPicks, nameWithMain } from "./CategoryChoices";
import { categoriesIn, inOrderFor, useCategories } from "./CategoryFields";
import { MoneyForm } from "./MoneyForm";
import { RecurringMark } from "./RecurringMark";
import { RowActions } from "./RowActions";
import { Table } from "./Table";
import { useGhost } from "./Skeleton";
import { ErrorNote } from "./ui";

export function entryTitle(entry: Entry): string {
  if (entry.kind === "TRANSFER") return `To ${entry.to_account_name}`;
  if (entry.kind === "CORRECTION") return "Balance correction";
  return entry.payee ?? entry.note ?? (entry.kind === "INCOME" ? "Income" : "Expense");
}

export const amountOf = (entry: Entry) => {
  if (entry.kind === "INCOME") return `+${rupeesExact(entry.amount)}`;
  if (entry.kind === "EXPENSE") return `−${rupeesExact(entry.amount)}`;
  return rupeesExact(entry.amount);
};
export const TONES: Partial<Record<Entry["kind"], string>> = { INCOME: "up", EXPENSE: "down" };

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
        <ErrorNote reveal error={remove.error} />
        {editing && <MoneyForm existing={editing} onClose={() => setEditing(null)} />}
      </>
    ),
  };
}

const QUICK = 4;
/** Drawn in the outline, before the categories are there. */
const UNKNOWN = ["0", "1", "2", "3"];

/** Asks what a payment was for. The answer is remembered for its payee, unless several categories fit that payee. */
function AskCategory({ entry }: { entry: Entry }) {
  const categories = useCategories();
  const isGhost = useGhost();
  const all = categories.data ?? [];
  const isClash = entry.category_options.length > 1;
  const isRemembered = !!entry.payee && !isClash;
  const save = useSave(
    (category: Category) =>
      entriesApi.save(entry.id, {
        kind: entry.kind as PaymentKind,
        account_id: entry.account_id,
        to_account_id: null,
        entry_date: entry.entry_date,
        amount: entry.amount,
        payee: entry.payee,
        category_id: category.id,
        note: entry.note,
        remember: isRemembered ? "ALWAYS" : "ONCE",
      }),
    undefined,
    (category: Category) =>
      isRemembered ? `${entry.payee} is ${nameWithMain(category, all)} from now on` : `Saved as ${nameWithMain(category, all)}`,
  );
  const choices = entry.category_options.length
    ? entry.category_options
    : categoriesIn(inOrderFor(entry.kind as PaymentKind, all), null)
        .filter((item) => !item.is_hidden)
        .slice(0, QUICK)
        .map((item) => item.id);
  if (!choices.length && !isGhost) return null;
  return (
    <span className="ask" role="group" aria-label={`What was ${entryTitle(entry)} for?`}>
      {isClash ? "Which one was it?" : "What was this for?"}
      <CategoryPicks
        options={choices.length ? choices : UNKNOWN}
        value={null}
        disabled={save.isPending}
        onPick={(id) => save.mutate(all.find((item) => item.id === id)!)}
      />
      <ErrorNote error={save.error} />
    </span>
  );
}

const NAMES = { TRANSFER: "Transfer", CORRECTION: "Correction" };

export function MoneyTable({ items, marked }: { items: Entry[]; marked?: Id }) {
  const { edit, actions, form } = useEntryActions();
  return (
    <>
      {form}
      <Table
        size="medium"
        rows={items}
        marked={marked}
        rowKey={(item) => item.id}
        columns={[
          {
            label: "Payee",
            bare: true,
            cell: (item) => (
              <>
                {entryTitle(item)}
                {item.source === "RECURRING" && <RecurringMark />}
                {item.note && item.payee && <span className="sub">{item.note}</span>}
                {(item.kind === "EXPENSE" || item.kind === "INCOME") && !item.category_id && <AskCategory entry={item} />}
              </>
            ),
          },
          {
            label: "Date",
            brief: "under",
            cell: (item) => (
              <>
                <span className="date-cell">{longDate(item.entry_date)}</span>
                {item.entry_time && <span className="sub">{timeOfDay(item.entry_time)}</span>}
              </>
            ),
          },
          {
            label: "Category",
            cell: (item) => {
              if (item.kind === "TRANSFER" || item.kind === "CORRECTION") return <span className="chip">{NAMES[item.kind]}</span>;
              if (item.category_name) {
                return (
                  <>
                    <CategoryMark id={item.category_id} />
                    {item.category_name}
                    {item.subcategory_name && <span className="sub">{item.subcategory_name}</span>}
                  </>
                );
              }
              return (
                <button type="button" className="text-button" onClick={() => edit(item)}>
                  More categories
                </button>
              );
            },
          },
          { label: "Account", cell: (item) => <AccountName id={item.account_id} name={item.account_name} /> },
          {
            label: "Amount",
            brief: "value",
            kind: "number",
            tone: (item) => TONES[item.kind] ?? "",
            cell: amountOf,
          },
          { label: "Actions", kind: "actions", cell: actions },
        ]}
      />
    </>
  );
}
