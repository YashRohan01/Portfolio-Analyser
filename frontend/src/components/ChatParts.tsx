import { ArrowRight, CircleCheck } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { accountsApi } from "../api/accounts";
import { assetsApi } from "../api/assets";
import { categoriesApi } from "../api/categories";
import type { FoundThing, Part, PartOf, Step, Thing } from "../api/chat";
import { type Id, PAGE } from "../api/client";
import { type Entry, type EntryInput, entriesApi } from "../api/entries";
import type { FormStart } from "../api/formStart";
import { goalsApi } from "../api/goals";
import { loansApi } from "../api/loans";
import { type Recurring, recurringApi } from "../api/recurring";
import { sipsApi } from "../api/sips";
import type { VoiceDraft } from "../api/voice";
import { useAccounts } from "../lib/accounts";
import { longDate, rupeesShort, timeNow, today } from "../lib/format";
import { counted } from "../lib/parts";
import { saveTurn } from "../lib/turn";
import { useSave, WhenSaved } from "../lib/useSave";
import { AccountForm } from "./AccountForm";
import { AssetForm } from "./AssetForm";
import { DeleteSip, EditSip } from "./EditSip";
import { Form } from "./Form";
import { GoalForm } from "./GoalForm";
import { HoldButton } from "./HoldButton";
import { LoadFirst } from "./LoadFirst";
import { LoanForm } from "./LoanForm";
import { ENTRY_KINDS, MoneyForm } from "./MoneyForm";
import { PaymentsCheck } from "./PaymentsCheck";
import { RecurringForm } from "./RecurringForm";
import { savedText, SeveralMoney, useSaveSeveral } from "./SeveralMoney";
import { SipForm } from "./SipForm";
import { TradesForm } from "./TradesForm";
import { Button, Dialog, ErrorNote } from "./ui";

const NAMES: Record<Thing, string> = {
  SIP: "SIP",
  PAYMENT: "recurring payment",
  TRANSACTION: "transaction",
  ASSET: "investment",
  ACCOUNT: "account",
  LOAN: "loan",
  GOAL: "goal",
};

type Props = {
  part: Part;
  requestId: Id;
  /** Opens its form at once, because that is what the microphone was for. */
  start?: boolean;
  /** What was saved, once it is. */
  done?: string;
  onDone: (text: string) => void;
  onOpen: (to: string) => void;
};

/** One thing that was asked for, ready to be checked. Each is saved by its own button. */
export function ChatPart({ part, requestId, start, done, onDone, onOpen }: Props) {
  if (done)
    return (
      <p className="chat-done" role="status">
        <CircleCheck size={16} aria-hidden />
        {done}
      </p>
    );
  switch (part.type) {
    case "PAYMENTS":
      return <PaymentsCheck part={part} requestId={requestId} onDone={onDone} />;
    case "MONEY":
      return <NewMoney part={part} start={start} onDone={onDone} />;
    case "TRANSACTIONS":
      return <NewTransactions part={part} start={start} onDone={onDone} />;
    case "INVESTMENT":
      return <NewInvestment part={part} start={start} onDone={onDone} onOpen={onOpen} />;
    case "FORM":
      return part.found.length ? <ChangeThing part={part} onDone={onDone} /> : <NewThing part={part} onDone={onDone} />;
    case "DELETE":
      return <DeleteThings part={part} onDone={onDone} />;
    case "STEP":
      return <SmallStep part={part} onDone={onDone} />;
    case "OPEN":
      return (
        <div className="chat-card">
          <p>{part.text}</p>
          <div className="actions">
            <Button kind="primary" onClick={() => onOpen(part.to)}>
              {part.label}
              <ArrowRight size={16} aria-hidden />
            </Button>
          </div>
        </div>
      );
    case "TEXT":
      return <p className="chat-text">{part.text}</p>;
  }
}

type PartProps<Type extends Part["type"]> = { part: PartOf<Type>; start?: boolean; onDone: (text: string) => void };

type FilledProps = { title: string; facts: ReactNode[]; button: string; start?: boolean; children: (close: () => void) => ReactNode };

/** Whether a form is open. One that opens by itself does so after the chat, so that it lies on top of it. */
function useOpen(start?: boolean) {
  const [isOpen, setOpen] = useState(false);
  useEffect(() => {
    if (start) setOpen(true);
  }, [start]);
  return [isOpen, setOpen] as const;
}

/** Says what was understood, and opens the form with all of it filled in. */
function Filled({ title, facts, button, start, children }: FilledProps) {
  const [open, setOpen] = useOpen(start);
  return (
    <div className="chat-card">
      <div>
        <b>{title}</b>
        <span className="sub">{facts.filter(Boolean).join(" · ")}</span>
      </div>
      <div className="actions">
        <Button kind="primary" onClick={() => setOpen(true)}>
          {button}
        </Button>
      </div>
      {open && children(() => setOpen(false))}
    </div>
  );
}

function NewMoney({ part: { draft }, start, onDone }: PartProps<"MONEY">) {
  const accounts = useAccounts().data ?? [];
  const kind = ENTRY_KINDS.find((item) => item.value === draft.kind)!.label;
  const title = `${kind}${draft.amount ? ` of ${rupeesShort(draft.amount)}` : ""}`;
  const facts = [
    draft.payee ?? draft.note,
    accounts.find((item) => item.id === draft.account_id)?.name,
    draft.entry_date === today() ? "Today" : longDate(draft.entry_date),
  ];
  return (
    <WhenSaved value={() => onDone(`${title} added`)}>
      <Filled title={title} facts={facts} button="Check and save" start={start}>
        {(close) => <MoneyForm spoken={draft} onClose={close} />}
      </Filled>
    </WhenSaved>
  );
}

/** Nothing to look at, so it can be saved as it is. */
const isReady = ({ amount, account_id, kind, to_account_id, highlights }: VoiceDraft) =>
  !!amount && !!account_id && (kind !== "TRANSFER" || !!to_account_id) && !highlights.length;

/** The category is left out, so that it is the one Kosh suggests. */
const entryOf = ({ kind, amount, account_id, to_account_id, entry_date, payee, note, request_id }: VoiceDraft): EntryInput => ({
  kind,
  amount: amount!,
  account_id: account_id!,
  to_account_id,
  entry_date,
  entry_time: timeNow(),
  payee,
  note,
  voice_request_id: request_id,
});

/** Several that were told together. They can be saved as they are, or looked through one by one. */
function NewTransactions({ part: { drafts }, start, onDone }: PartProps<"TRANSACTIONS">) {
  const accounts = useAccounts().data ?? [];
  const [open, setOpen] = useOpen(start);
  const done = (count: number) => onDone(savedText(count));
  const save = useSaveSeveral(done);
  const canSave = drafts.every(isReady);
  const nameOf = (id: Id | null) => accounts.find((item) => item.id === id)?.name;
  return (
    <div className="chat-card">
      <h3 className="found-count">{counted(drafts.length, "transaction")} found</h3>
      <ol className="told">
        {drafts.map((draft, place) => {
          const facts = [nameOf(draft.account_id), nameOf(draft.to_account_id)].filter(Boolean).join(" to ");
          const day = draft.entry_date === today() ? "Today" : longDate(draft.entry_date);
          return (
            <li key={place}>
              <span>
                {draft.payee ?? draft.note ?? ENTRY_KINDS.find((item) => item.value === draft.kind)!.label}
                <span className="sub">{[facts, day].filter(Boolean).join(" · ")}</span>
                {!isReady(draft) && <span className="told-check">{draft.highlights[0]?.text ?? "Something is missing."}</span>}
              </span>
              <b>
                {draft.kind === "INCOME" && "+"}
                {draft.amount ? rupeesShort(draft.amount) : "No amount"}
              </b>
            </li>
          );
        })}
      </ol>
      <ErrorNote error={save.error} />
      <div className="actions">
        <Button kind={canSave ? "plain" : "primary"} onClick={() => setOpen(true)}>
          Check one by one
        </Button>
        {canSave && (
          <Button kind="primary" disabled={save.isPending} onClick={() => save.mutate(drafts.map(entryOf), { onError: saveTurn.refused })}>
            Save all {drafts.length}
          </Button>
        )}
      </div>
      {open && <SeveralMoney drafts={drafts} onSaved={done} onClose={() => setOpen(false)} />}
    </div>
  );
}

function NewInvestment({ part: { draft }, start, onDone, onOpen }: PartProps<"INVESTMENT"> & { onOpen: (to: string) => void }) {
  const name = draft.fund?.scheme_name ?? draft.stock?.name ?? draft.name ?? "an investment";
  const title = draft.sip ? `New SIP in ${name}` : counted(draft.trades.length || 1, "purchase or sale", "purchases and sales");
  const facts = draft.sip ? [draft.sip.amount && rupeesShort(draft.sip.amount)] : [name];
  return (
    <WhenSaved value={() => onDone(draft.sip ? `SIP in ${name} added` : `Saved for ${name}`)}>
      <Filled title={title} facts={facts} button="Check and save" start={start}>
        {(close) => (draft.sip ? <SipForm spoken={draft} onClose={close} onCreated={start ? (sip) => onOpen(`/sips/${sip.id}`) : close} /> : <TradesForm spoken={draft} onClose={close} />)}
      </Filled>
    </WhenSaved>
  );
}

const factsOf = ({ amount, name, date, end_date, note }: FormStart) => [
  name,
  amount && rupeesShort(amount),
  date && longDate(date),
  end_date && `until ${longDate(end_date)}`,
  note,
];

function NewThing({ part: { thing, values }, onDone }: PartProps<"FORM">) {
  const title = `New ${NAMES[thing]}`;
  return (
    <WhenSaved value={() => onDone(`${title} added`)}>
      <Filled title={title} facts={factsOf(values)} button="Fill in the rest">
        {(close) => {
          const props = { start: values, onClose: close };
          if (thing === "PAYMENT") return <RecurringForm {...props} />;
          if (thing === "LOAN") return <LoanForm {...props} />;
          if (thing === "GOAL") return <GoalForm {...props} />;
          if (thing === "ACCOUNT") return <AccountForm {...props} />;
          return <AssetForm {...props} />;
        }}
      </Filled>
    </WhenSaved>
  );
}

/** One of those that fit, opened in its form with the changes filled in. */
function ChangeThing({ part: { found, values }, onDone }: PartProps<"FORM">) {
  const [open, setOpen] = useState<FoundThing | null>(null);
  return (
    <div className="chat-card">
      <div>
        <b>{found.length > 1 ? "Which one do you mean?" : "Open it to check the change"}</b>
        <span className="sub">{factsOf(values).filter(Boolean).join(" · ")}</span>
      </div>
      <ul className="chat-things">
        {found.map((item) => (
          <li key={item.ref}>
            <button type="button" className="chat-thing" onClick={() => setOpen(item)}>
              <span>
                {item.name}
                <span className="sub">{item.detail}</span>
              </span>
              <ArrowRight size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <WhenSaved value={() => onDone(`${open.name} changed`)}>
          <ThingForm of={open} start={values} onClose={() => setOpen(null)} />
        </WhenSaved>
      )}
    </div>
  );
}

/** The list comes in pages. */
async function findPayment(ref: Id): Promise<Recurring | undefined> {
  for (let offset = 0; ; offset += PAGE) {
    const { items, total } = await recurringApi.list({ limit: PAGE, offset });
    const found = items.find((item) => item.kind === "PAYMENT" && item.ref === ref);
    if (found || offset + PAGE >= total) return found;
  }
}

const withAnswers = (entry: Entry, { amount, date, account_id, category_id, note, name }: FormStart): Entry => ({
  ...entry,
  amount: amount ?? entry.amount,
  entry_date: date ?? entry.entry_date,
  account_id: account_id ?? entry.account_id,
  category_id: category_id ?? entry.category_id,
  note: note ?? entry.note,
  payee: name ?? entry.payee,
});

function ThingForm({ of: { thing, ref, name, entry }, start, onClose }: { of: FoundThing; start: FormStart; onClose: () => void }) {
  const title = `Edit ${name}`;
  const props = { start, onClose };
  if (thing === "TRANSACTION") return <MoneyForm existing={withAnswers(entry!, start)} onClose={onClose} />;
  if (thing === "SIP")
    return (
      <LoadFirst title="Edit SIP" of={["sip", ref]} load={() => sipsApi.get(ref)} onClose={onClose}>
        {(sip) => <EditSip sip={sip} onClose={onClose} onDeleted={onClose} />}
      </LoadFirst>
    );
  if (thing === "PAYMENT")
    return (
      <LoadFirst title={title} of={["recurring", "one", ref]} load={() => findPayment(ref)} onClose={onClose}>
        {(found) => <RecurringForm existing={found} {...props} />}
      </LoadFirst>
    );
  if (thing === "LOAN")
    return (
      <LoadFirst title={title} of={["loans"]} load={loansApi.list} onClose={onClose}>
        {(loans) => <LoanForm existing={loans.find((item) => item.id === ref)} {...props} />}
      </LoadFirst>
    );
  if (thing === "GOAL")
    return (
      <LoadFirst title={title} of={["goal", ref]} load={() => goalsApi.get(ref)} onClose={onClose}>
        {(goal) => <GoalForm existing={goal} {...props} />}
      </LoadFirst>
    );
  if (thing === "ACCOUNT")
    return (
      <LoadFirst title={title} of={["account", ref]} load={() => accountsApi.get(ref)} onClose={onClose}>
        {(account) => <AccountForm existing={account} {...props} />}
      </LoadFirst>
    );
  return (
    <LoadFirst title={title} of={["asset", ref]} load={() => assetsApi.get(ref)} onClose={onClose}>
      {(asset) => <AssetForm existing={asset} {...props} />}
    </LoadFirst>
  );
}

const REMOVE: Record<Exclude<Thing, "SIP">, (ref: Id) => Promise<void>> = {
  PAYMENT: recurringApi.remove,
  TRANSACTION: entriesApi.remove,
  ASSET: assetsApi.remove,
  ACCOUNT: accountsApi.remove,
  LOAN: loansApi.remove,
  GOAL: goalsApi.remove,
};

function DeleteThings({ part: { found, total, is_sure }, onDone }: PartProps<"DELETE">) {
  const [chosen, setChosen] = useState<Id[]>(() => (is_sure ? found.map((item) => item.ref) : []));
  const [sip, setSip] = useState<FoundThing | null>(null);
  const { thing } = found[0];
  const ticked = found.filter((item) => chosen.includes(item.ref));
  const what = counted(ticked.length, NAMES[thing]);
  const remove = useSave<void, void>(
    async () => {
      // One after the other. What can't be deleted stays ticked, with the reason.
      for (const item of ticked) {
        await REMOVE[item.thing as Exclude<Thing, "SIP">](item.ref);
        setChosen((left) => left.filter((ref) => ref !== item.ref));
      }
    },
    () => onDone(`${what} deleted`),
    `${what} deleted`,
  );
  const isSip = thing === "SIP"; // it also asks what happens to the purchases
  return (
    <div className="chat-card">
      <b>{total > 1 ? "Which of these are to go?" : "Delete this?"}</b>
      {total > found.length && (
        <p className="hint">
          These are the newest {found.length} of {total}.
        </p>
      )}
      <ul className="chat-things">
        {found.map((item) => (
          <li key={item.ref}>
            {isSip ? (
              <button type="button" className="chat-thing" onClick={() => setSip(item)}>
                <span>
                  {item.name}
                  <span className="sub">{item.detail}</span>
                </span>
                <ArrowRight size={16} aria-hidden />
              </button>
            ) : (
              <label className="choice">
                <input
                  type="checkbox"
                  checked={chosen.includes(item.ref)}
                  onChange={(event) =>
                    setChosen(event.target.checked ? [...chosen, item.ref] : chosen.filter((other) => other !== item.ref))
                  }
                />
                <span>
                  {item.name}
                  <span className="sub">{item.detail}</span>
                </span>
              </label>
            )}
          </li>
        ))}
      </ul>
      <ErrorNote error={remove.error} />
      {!isSip && (
        <div className="actions">
          <HoldButton className="button button-danger" disabled={!ticked.length || remove.isPending} onConfirm={() => remove.mutate()}>
            {ticked.length > 1 ? `Hold to delete ${ticked.length}` : "Hold to delete"}
          </HoldButton>
        </div>
      )}
      {sip && (
        <LoadFirst title="Delete SIP" of={["sip", sip.ref]} load={() => sipsApi.get(sip.ref)} onClose={() => setSip(null)}>
          {(details) => (
            <Dialog title={`Delete the SIP in ${details.name}`} onClose={() => setSip(null)} narrow>
              <DeleteSip sip={details} onDeleted={() => onDone(`SIP in ${sip.name} deleted`)} />
            </Dialog>
          )}
        </LoadFirst>
      )}
    </div>
  );
}

type Small = { button: string; said: string; run: (ref: Id, values: FormStart, past: boolean) => Promise<unknown> };

const STEPS: Record<Step, Small> = {
  ADD_CATEGORY: {
    button: "Add category",
    said: "Category added",
    run: (_, { name, category_id }) => categoriesApi.add({ name: name!, parent_id: category_id ?? null }),
  },
  RENAME_CATEGORY: {
    button: "Rename it",
    said: "Category renamed",
    run: (ref, { name }) => categoriesApi.change(ref, { name: name! }),
  },
  ADD_RULE: {
    button: "Save rule",
    said: "Rule saved",
    run: (_, { name, category_id }, past) =>
      categoriesApi.saveRule(null, {
        kind: "EXPENSE",
        match: "PAYEE",
        text: name!,
        category_id: category_id!,
        apply_to: past ? "UNCATEGORISED" : "NONE",
      }),
  },
  SET_BALANCE: { button: "Set balance", said: "Balance corrected", run: (ref, { amount }) => accountsApi.correct(ref, amount!) },
  SET_OWED: {
    button: "Save amount",
    said: "Amount owed updated",
    run: (ref, { amount }) => loansApi.setOwed(ref, { owed: amount!, on: today() }),
  },
  CLOSE_ACCOUNT: { button: "Close account", said: "Account closed", run: (ref) => accountsApi.close(ref) },
  FINISH_GOAL: { button: "Mark as done", said: "Goal marked as done", run: (ref) => goalsApi.setDone(ref, true) },
};

/** A change too small for a form: the old value, the new one and a button. */
function SmallStep({ part: { step, title, before, after, ref, values }, onDone }: PartProps<"STEP">) {
  const [past, setPast] = useState(true);
  const { button, said, run } = STEPS[step];
  const save = useSave<void, unknown>(() => run(ref ?? "", values, past), () => onDone(said), said);
  return (
    <Form className="chat-card" submit={button} onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
      <b>{title}</b>
      {after && (
        <div className="terms">
          {before && (
            <>
              <div className="terms-side">
                <span className="terms-when">Until now</span>
                <b>{before}</b>
              </div>
              <ArrowRight size={18} aria-hidden />
            </>
          )}
          <div className="terms-side">
            {before && <span className="terms-when">From now on</span>}
            <b>{after}</b>
          </div>
        </div>
      )}
      {step === "ADD_RULE" && (
        <label className="check">
          <input type="checkbox" checked={past} onChange={(event) => setPast(event.target.checked)} />
          Also past transactions that have no category yet
        </label>
      )}
      {step === "CLOSE_ACCOUNT" && <p className="hint">Its transactions stay. You can open it again on its page.</p>}
    </Form>
  );
}
