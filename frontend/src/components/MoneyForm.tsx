import type { Id } from "../api/client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import type { Account } from "../api/accounts";
import { categoriesApi, type Suggestion } from "../api/categories";
import { type Entry, type EntryInput, type EntryKind, entriesApi, type Remember } from "../api/entries";
import type { VoiceDraft, VoiceField } from "../api/voice";
import { cardText, useAccounts } from "../lib/accounts";
import { timeNow, today } from "../lib/format";
import { saveTurn, useWait, waitText } from "../lib/turn";
import { useDebounced } from "../lib/useDebounced";
import { useSave } from "../lib/useSave";
import { accountChoices } from "./AccountField";
import { CategoryChoices } from "./CategoryChoices";
import { useCategories } from "./CategoryFields";
import { CategoryPicker } from "./CategoryPicker";
import { Combobox } from "./Combobox";
import { Form } from "./Form";
import { NoteField } from "./NoteField";
import { Segments } from "./Segments";
import { Choose } from "./Choose";
import { Dialog, ErrorNote, Field, Loading } from "./ui";
import { Heard } from "./Heard";
import { NumberInput } from "./NumberInput";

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

export type MoneyStart = {
  kind?: EntryKind;
  account_id?: Id;
};

/** The main button while there are more to check. */
export const NEXT = "Next";

/** One of several transactions. Each is kept until the last one is checked, and then they are saved together. */
export type MoneyStep = {
  at: number;
  /** What was filled in before going to another one. */
  kept?: MoneyAnswers;
  submit: string;
  onNext: (body: EntryInput) => void;
  onBack?: (body: MoneyAnswers) => void;
  aside?: ReactNode;
  busy: boolean;
  error: unknown;
};
export type MoneyAnswers = Omit<EntryInput, "account_id"> & { account_id: Id | null };

type Props = {
  title?: string;
  step?: MoneyStep;
  existing?: Entry;
  start?: MoneyStart;
  /** Filled in from what was said. */
  spoken?: VoiceDraft;
  onClose: () => void;
  top?: ReactNode;
};

/** One form for expenses, income and transfers. */
export function MoneyForm({ existing, title, ...props }: Props) {
  const accounts = useAccounts();
  // The accounts it already uses can stay, even when they were closed since
  const usable = accounts.data?.filter(
    (item) => !item.closed_on || item.id === existing?.account_id || item.id === existing?.to_account_id,
  );
  return (
    <Dialog title={title ?? (existing ? "Edit transaction" : "Add transaction")} onClose={props.onClose} steady>
      <ErrorNote error={accounts.error} />
      {accounts.isPending && <Loading what="your accounts" />}
      {usable && !usable.length && <p>Add a bank account, card, wallet or cash first. Then you can add what you spend from it.</p>}
      {!!usable?.length && <Fields key={props.step?.at} existing={existing} accounts={usable} {...props} />}
    </Dialog>
  );
}

function Fields({ existing, start, spoken, step, onClose, top, accounts }: Props & { accounts: Account[] }) {
  const lastUsed = accounts.find((item) => item.last_used) ?? accounts[0];
  const kept = step?.kept;
  const [kind, setKind] = useState<EntryKind>((existing?.kind as EntryKind) ?? kept?.kind ?? spoken?.kind ?? start?.kind ?? "EXPENSE");
  const [amount, setAmount] = useState(existing?.amount ?? kept?.amount ?? spoken?.amount ?? "");
  const [accountId, setAccountId] = useState<Id | null>(
    kept ? kept.account_id : spoken ? spoken.account_id : (existing?.account_id ?? start?.account_id ?? lastUsed.id),
  );
  const [toId, setToId] = useState<Id | null>(existing?.to_account_id ?? kept?.to_account_id ?? spoken?.to_account_id ?? null);
  const [date, setDate] = useState(existing?.entry_date ?? kept?.entry_date ?? spoken?.entry_date ?? today());
  // One that was saved without a time can stay that way
  const [time, setTime] = useState(existing ? (existing.entry_time?.slice(0, 5) ?? "") : (kept?.entry_time ?? timeNow()));
  const [payee, setPayee] = useState(existing?.payee ?? (kept ?? spoken)?.payee ?? "");
  const [note, setNote] = useState(existing?.note ?? (kept ?? spoken)?.note ?? "");
  // Until the user picks a category, it follows the payee
  const [own, setOwn] = useState<Id | null | undefined>((existing ?? kept)?.category_id);
  const [answer, setAnswer] = useState<Remember | null>(kept?.remember ?? null);
  // A field that was pointed out is fine once the user has changed it
  const [seen, setSeen] = useState<VoiceField[]>(() => (kept ? (spoken?.highlights.map((item) => item.field) ?? []) : []));
  const check = (field: VoiceField) => (seen.includes(field) ? undefined : spoken?.highlights.find((item) => item.field === field)?.text);
  const changed = (field: VoiceField) => spoken && setSeen((fields) => [...fields, field]);

  const isTransfer = kind === "TRANSFER";
  const name = payee.trim();
  const settledPayee = useDebounced(name);
  const settledNote = useDebounced(note.trim());
  const categories = useCategories();
  const past = useQuery({
    queryKey: ["payees", settledPayee],
    queryFn: () => entriesApi.payees(settledPayee),
    enabled: !isTransfer,
    placeholderData: keepPreviousData,
  });
  const suggested = useQuery({
    queryKey: ["suggestion", kind, settledPayee, settledNote],
    queryFn: () => categoriesApi.suggest(settledPayee, isTransfer ? "EXPENSE" : kind, settledNote),
    placeholderData: (last, query) => (query?.queryKey[2] === settledPayee && query.queryKey[1] === kind ? last : undefined),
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
  const body = {
    kind,
    to_account_id: isTransfer ? toId : null,
    entry_date: date,
    entry_time: time || null,
    amount,
    payee: isTransfer ? null : name || null,
    category_id: isTransfer ? null : categoryId,
    note: note.trim() || null,
    voice_request_id: spoken?.request_id,
    remember,
  } satisfies Omit<EntryInput, "account_id">;
  const others = accounts.filter((item) => item.id !== accountId);

  const cardHint = (id: Id | null) => {
    const account = accounts.find((item) => item.id === id);
    return account && cardText(account);
  };
  const accountPicker = (
    label: string,
    name: "account_id" | "to_account_id",
    value: Id | null,
    onChange: (id: Id) => void,
    list: Account[],
  ) => (
    <Field label={label} check={check(name)} hint={cardHint(value)}>
      {(field) => (
        <Choose
          {...field}
          required
          value={value ?? ""}
          choices={accountChoices(list)}
          onChange={(next) => {
            changed(name);
            onChange(next);
          }}
        />
      )}
    </Field>
  );

  return (
    <Form
      submit={step ? step.submit : existing ? "Save changes" : `Save ${kind.toLowerCase()}`}
      busy={step ? step.busy : save.isPending}
      blocked={!existing && (!step || step.submit !== NEXT) && wait > 0 && waitText(wait)}
      error={step ? step.error : save.error}
      onBack={step?.onBack && (() => step.onBack!({ ...body, account_id: accountId }))}
      aside={step?.aside}
      onSubmit={() => {
        if (accountId === null) return; // never the case, because the box is required
        if (step) step.onNext({ ...body, account_id: accountId });
        else save.mutate({ ...body, account_id: accountId }, { onError: saveTurn.refused });
      }}
    >
      {top}
      {spoken && <Heard words={spoken.transcript} />}
      <Segments label="Type" options={ENTRY_KINDS} value={kind} onChange={setKind} />
      <Field label="Amount (₹)" check={check("amount")}>
        {(field) => (
          <NumberInput
            {...field}
            money
            placeholder="e.g. 450"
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
      <div className="field-row">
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
        <Field label={existing && !existing.entry_time ? "Time, optional" : "Time"}>
          {(field) => (
            <input
              {...field}
              type="time"
              required={!existing || !!existing.entry_time}
              max={date === today() ? timeNow() : undefined}
              value={time}
              onChange={(event) => setTime(event.target.value)}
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
          <CategoryPicker
            categories={categories.data ?? []}
            kind={kind}
            value={categoryId}
            onChange={setOwn}
            none="No category"
            hint={categoryHint(suggestion, name, categoryId)}
          />
          <CategoryChoices options={suggestion?.reason === "ASK" ? suggestion.options : []} value={categoryId} onPick={setOwn} />
          {asks && (
            <div className="field">
              <span className="field-label">For {name}, next time</span>
              <Segments label={`For ${name}, next time`} options={ANSWERS} value={remember} onChange={setAnswer} />
              {remember === "ALWAYS" && <p className="hint">Earlier payments to {name} without a category get it too.</p>}
            </div>
          )}
        </>
      )}
      <NoteField value={note} onChange={setNote} />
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

function categoryHint(suggestion: Suggestion | undefined, payee: string, categoryId: Id | null): string {
  if (!suggestion && categoryId) return "";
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
