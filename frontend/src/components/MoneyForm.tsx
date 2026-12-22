import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { Account } from "../api/accounts";
import { categoriesApi, type Suggestion } from "../api/categories";
import { type Entry, type EntryInput, type EntryKind, entriesApi, type Remember } from "../api/entries";
import type { VoiceDraft, VoiceField } from "../api/voice";
import { balanceText, useAccounts } from "../lib/accounts";
import { today } from "../lib/format";
import { saveTurn, useWait, waitText } from "../lib/turn";
import { useDebounced } from "../lib/useDebounced";
import { useSave } from "../lib/useSave";
import { Combobox } from "./Combobox";
import { Form } from "./Form";
import { Segments } from "./Segments";
import { Button, Dialog, ErrorNote, Field, Fold, Loading } from "./ui";

export const ENTRY_KINDS = [
  { value: "EXPENSE", label: "Expense" },
  { value: "INCOME", label: "Income" },
  { value: "TRANSFER", label: "Transfer" },
] as const satisfies readonly { value: EntryKind; label: string }[];

const ANSWERS = [
  { value: "ALWAYS", label: "Always this" },
  { value: "ASK", label: "Ask each time" },
  { value: "ONCE", label: "Just this once" },
] as const satisfies readonly { value: Remember; label: string }[];

export const useCategories = () => useQuery({ queryKey: ["categories"], queryFn: categoriesApi.list });

export type MoneyStart = {
  kind?: EntryKind;
  account_id?: number;
};

type Props = {
  existing?: Entry;
  start?: MoneyStart;
  /** Filled in from what was said. */
  spoken?: VoiceDraft;
  onClose: () => void;
  top?: ReactNode;
};

/** One form for expenses, income and transfers. */
export function MoneyForm({ existing, ...props }: Props) {
  const accounts = useAccounts();
  // The accounts it already uses can stay, even when they were closed since
  const usable = accounts.data?.filter(
    (item) => !item.closed_on || item.id === existing?.account_id || item.id === existing?.to_account_id,
  );
  return (
    <Dialog title={existing ? "Edit transaction" : "Add transaction"} onClose={props.onClose} steady>
      <ErrorNote error={accounts.error} />
      {accounts.isPending && <Loading what="your accounts" />}
      {usable && !usable.length && (
        <p>Add a bank account, card, wallet or cash first. Then you can add what you spend from it.</p>
      )}
      {!!usable?.length && <Fields existing={existing} accounts={usable} {...props} />}
    </Dialog>
  );
}

function Fields({ existing, start, spoken, onClose, top, accounts }: Props & { accounts: Account[] }) {
  const lastUsed = accounts.find((item) => item.last_used) ?? accounts[0];
  const [kind, setKind] = useState<EntryKind>((existing?.kind as EntryKind) ?? start?.kind ?? "EXPENSE");
  const [amount, setAmount] = useState(existing?.amount ?? spoken?.amount ?? "");
  const [accountId, setAccountId] = useState<number | null>(
    spoken ? spoken.account_id : (existing?.account_id ?? start?.account_id ?? lastUsed.id),
  );
  const [toId, setToId] = useState<number | null>(existing?.to_account_id ?? spoken?.to_account_id ?? null);
  const [date, setDate] = useState(existing?.entry_date ?? spoken?.entry_date ?? today());
  const [payee, setPayee] = useState(existing?.payee ?? spoken?.payee ?? "");
  const [note, setNote] = useState(existing?.note ?? spoken?.note ?? "");
  // Until the user picks a category, it follows the payee
  const [own, setOwn] = useState<number | null | undefined>(existing ? existing.category_id : undefined);
  const [answer, setAnswer] = useState<Remember | null>(null);
  // A field that was pointed out is fine once the user has changed it
  const [seen, setSeen] = useState<VoiceField[]>([]);
  const check = (field: VoiceField) =>
    seen.includes(field) ? undefined : spoken?.highlights.find((item) => item.field === field)?.text;
  const changed = (field: VoiceField) => spoken && setSeen((fields) => [...fields, field]);

  const isTransfer = kind === "TRANSFER";
  const name = payee.trim();
  const settledPayee = useDebounced(name);
  const categories = useCategories();
  const past = useQuery({
    queryKey: ["payees", settledPayee],
    queryFn: () => entriesApi.payees(settledPayee),
    enabled: !isTransfer,
    placeholderData: keepPreviousData,
  });
  const suggested = useQuery({
    queryKey: ["suggestion", kind, settledPayee],
    queryFn: () => categoriesApi.suggest(settledPayee, isTransfer ? "EXPENSE" : kind),
    enabled: !isTransfer && settledPayee.length > 0,
  });
  const suggestion = name && settledPayee === name ? suggested.data : undefined;
  const categoryId = own === undefined ? (suggestion?.category_id ?? null) : own;

  const draft = useDebounced({
    kind,
    account_id: accountId ?? undefined,
    to_account_id: isTransfer ? toId : null,
    entry_date: date || undefined,
    amount: Number(amount) > 0 ? amount : undefined,
    payee: name || null,
  });
  const warnings = useQuery({
    queryKey: ["entry-check", draft, existing?.id],
    queryFn: () => entriesApi.check(draft, existing?.id),
    enabled: !!draft.amount,
    placeholderData: keepPreviousData,
  });

  // Ask how to remember a payee only when the chosen category isn't what it would get by itself
  const asks = !isTransfer && !!name && categoryId !== null && !!suggestion && suggestion.category_id !== categoryId;
  const remember = asks ? (answer ?? (suggestion.reason === "UNKNOWN" && !existing ? "ALWAYS" : "ONCE")) : "ONCE";

  const wait = useWait(saveTurn);
  const save = useSave(
    (body: EntryInput) => entriesApi.save(existing?.id ?? null, body),
    () => {
      if (!existing) saveTurn.used();
      onClose();
    },
    existing ? "Transaction changed" : "Transaction added",
  );
  const shown = (categories.data ?? []).filter((item) => item.kind === kind && (!item.is_hidden || item.id === categoryId));
  const others = accounts.filter((item) => item.id !== accountId);

  const pickKind = (next: EntryKind) => {
    changed("kind");
    setKind(next);
    setOwn(undefined); // expenses and income have their own categories
  };

  const accountPicker = (
    label: string,
    name: "account_id" | "to_account_id",
    value: number | null,
    onChange: (id: number) => void,
    list: Account[],
  ) => (
    <Field label={label} check={check(name)}>
      {(field) => (
        <select
          {...field}
          required
          value={value ?? ""}
          onChange={(event) => {
            changed(name);
            onChange(Number(event.target.value));
          }}
        >
          {value === null && <option value="">Choose an account</option>}
          {list.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}, {balanceText(item)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );

  return (
    <Form
      submit={existing ? "Save changes" : `Save ${kind.toLowerCase()}`}
      busy={save.isPending}
      blocked={!existing && wait > 0 && waitText(wait)}
      error={save.error}
      onSubmit={() => {
        if (accountId === null) return; // never the case, because the box is required
        save.mutate(
          {
            kind,
            account_id: accountId,
            to_account_id: isTransfer ? toId : null,
            entry_date: date,
            amount,
            payee: isTransfer ? null : name || null,
            category_id: isTransfer ? null : categoryId,
            note: note.trim() || null,
            voice_request_id: spoken?.request_id,
            remember,
          },
          { onError: saveTurn.refused },
        );
      }}
    >
      {top}
      {spoken && (
        <div className="heard">
          <p>
            <span className="hint">Heard</span> “{spoken.transcript}”
          </p>
          {spoken.kind_said && !seen.includes("kind") && (
            <div className="notice heard-question" role="status">
              <p>
                You pressed {BUTTON_NAMES[spoken.kind]}, but this sounds like {kindName(spoken.kind_said)}. Which is it?
              </p>
              <div className="actions">
                {[spoken.kind_said, spoken.kind].map((option) => (
                  <Button key={option} onClick={() => pickKind(option)}>
                    {ENTRY_KINDS.find((item) => item.value === option)?.label}
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <Segments label="Type" options={ENTRY_KINDS} value={kind} onChange={pickKind} />
      <div className="field-row">
        <Field label="Amount (₹)" check={check("amount")}>
          {(field) => (
            <input
              {...field}
              type="number"
              placeholder="e.g. 450"
              inputMode="decimal"
              min="0.01"
              step="0.01"
              required
              value={amount}
              onChange={(event) => {
                changed("amount");
                setAmount(event.target.value);
              }}
            />
          )}
        </Field>
        <Field label="Date" check={check("entry_date")}>
          {(field) => (
            <input
              {...field}
              type="date"
              required
              max={today()}
              value={date}
              onChange={(event) => {
                changed("entry_date");
                setDate(event.target.value);
              }}
            />
          )}
        </Field>
      </div>
      {isTransfer ? (
        <>
          <div className="field-row">
            {accountPicker(
              "From",
              "account_id",
              accountId,
              (id) => (id === toId ? (setToId(accountId), setAccountId(id)) : setAccountId(id)),
              accounts,
            )}
            {accountPicker("To", "to_account_id", toId, setToId, others)}
          </div>
          <p className="hint">
            {others.length
              ? "Use this for money between your own accounts, cash from an ATM and paying a card bill. It isn't counted as spending."
              : "Add a second account to move money between them. Cash is an account too."}
          </p>
        </>
      ) : (
        <>
          {accountPicker(kind === "INCOME" ? "Into" : "Paid from", "account_id", accountId, setAccountId, accounts)}
          <Combobox
            label={kind === "INCOME" ? "Received from" : "Paid to"}
            hint={kind === "INCOME" ? "Such as your employer" : "A shop, app or person"}
            example={kind === "INCOME" ? "e.g. Infosys" : "e.g. Swiggy"}
            text={payee}
            check={check("payee")}
            onText={(text) => {
              changed("payee");
              setPayee(text);
              setAnswer(null);
              if (!existing) setOwn(undefined);
            }}
            options={past.data?.filter((item) => item.payee !== payee).map((item) => ({ key: item.payee, title: item.payee }))}
            onPick={(picked) => {
              changed("payee");
              setPayee(String(picked));
              setAnswer(null);
              setOwn(undefined);
            }}
          />
          <Field label="Category" hint={categoryHint(suggestion, name, categoryId)}>
            {(field) => (
              <select
                {...field}
                value={categoryId ?? ""}
                onChange={(event) => setOwn(event.target.value ? Number(event.target.value) : null)}
              >
                <option value="">Choose a category</option>
                {shown.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {asks && (
            <div className="field">
              <span className="field-label">For {name}, next time</span>
              <Segments label={`For ${name}, next time`} options={ANSWERS} value={remember} onChange={setAnswer} />
              {remember === "ALWAYS" && <p className="hint">Earlier payments to {name} without a category get it too.</p>}
            </div>
          )}
        </>
      )}
      <Fold title="Add a note" summary="Optional" open={!!note}>
        <Field label="Note">
          {(field) => (
            <input
              {...field}
              type="text"
              placeholder="e.g. Dinner with friends"
              maxLength={200}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </Field>
      </Fold>
      {draft.amount && warnings.data?.length ? (
        <div className="notice" role="status">
          {warnings.data.map((item) => (
            <p key={item.kind}>{item.text}</p>
          ))}
        </div>
      ) : null}
    </Form>
  );
}

const BUTTON_NAMES: Record<EntryKind, string> = { EXPENSE: "Add expense", INCOME: "Add income", TRANSFER: "Transfer" };
const kindName = (kind: EntryKind) => ({ EXPENSE: "an expense", INCOME: "income", TRANSFER: "a transfer" })[kind];

function categoryHint(suggestion: Suggestion | undefined, payee: string, categoryId: number | null): string {
  if (!suggestion) return "Filled in from who it was paid to";
  if (suggestion.reason === "UNKNOWN") return categoryId ? "" : `${payee} is new. What was it for?`;
  if (suggestion.reason === "ASK") return `You asked to choose each time for ${payee}`;
  if (suggestion.category_id !== categoryId) return "Your own choice";
  return {
    REMEMBERED: `Remembered for ${payee}`,
    KEYWORD: "From your own rule",
    MERCHANT: "From the list of known merchants",
    WORDS: "From what it was for",
  }[suggestion.reason];
}
