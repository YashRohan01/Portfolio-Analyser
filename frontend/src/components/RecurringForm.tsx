import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { useState } from "react";
import type { Account } from "../api/accounts";
import { assetsApi } from "../api/assets";
import { categoriesApi } from "../api/categories";
import type { Id } from "../api/client";
import { type FormStart, typed } from "../api/formStart";
import { type Recurring, type RecurringLink, recurringApi, type Schedule } from "../api/recurring";
import { sipsApi } from "../api/sips";
import { useAccounts } from "../lib/accounts";
import { longDate, lowerFirst, rupees, today, weekday } from "../lib/format";
import { firstPurchase, MONTHLY, type Recurrence, recurrenceText, repeatOnFor, rhythmText } from "../lib/recurrence";
import { useDebounced } from "../lib/useDebounced";
import { useSave } from "../lib/useSave";
import { accountChoices, usualAccount } from "./AccountField";
import { useCategories } from "./CategoryFields";
import { CategoryPicker } from "./CategoryPicker";
import { Choose } from "./Choose";
import { Form, type Step } from "./Form";
import { NoteField } from "./NoteField";
import { CheckPayment, isNewTerms, type Shown } from "./PaymentTerms";
import { RecurrenceDialog } from "./RecurrenceDialog";
import { useRemoveLater } from "./RemoveLater";
import { Dialog, ErrorNote, Field, Loading } from "./ui";
import { NumberInput } from "./NumberInput";

type Props = { existing?: Recurring; /** Said in the chat. It goes over what was saved. */ start?: FormStart; onClose: () => void };

const NOTHING = "nothing";
const keyOf = (link: RecurringLink) => `${link.kind} ${link.ref}`;
/** These take their own money on their own dates. A payment beside them would take it twice. */
const paysItself = (link: RecurringLink | undefined) => link?.kind === "SIP" || link?.kind === "INSTALMENT";

/** Money that leaves an account again and again, with or without something that it goes into. */
export function RecurringForm({ existing, start, onClose }: Props) {
  const accounts = useAccounts();
  const links = useQuery({ queryKey: ["recurring", "links"], queryFn: recurringApi.links });
  const usable = accounts.data?.filter((item) => !item.closed_on || item.id === existing?.account_id);
  return (
    <Dialog title={existing ? `Edit ${existing.name}` : "Add recurring payment"} onClose={onClose} steady>
      <ErrorNote error={accounts.error ?? links.error} />
      {(accounts.isPending || links.isPending) && <Loading what="your accounts" />}
      {usable && !usable.length && <p>Add a bank account, card, wallet or cash first. Then payments can be taken from it.</p>}
      {!!usable?.length && links.data && <Fields existing={existing} start={start} accounts={usable} links={links.data} onClose={onClose} />}
    </Dialog>
  );
}

/** A payment as it is, for the card with the old and the new one. */
export const termsOf = (item: Recurring): Shown => ({
  amount: item.amount,
  quantity: null,
  frequency: item.frequency,
  next_date: item.next_date,
  end_date: item.plan?.end_date ?? null,
  account_name: item.account_name,
  status: item.status === "PAUSED" ? "PAUSED" : "ACTIVE",
});

/** What it goes into now stays in the list, although a loan that is paid already isn't offered for another payment. */
function withCurrent(links: RecurringLink[], existing?: Recurring): RecurringLink[] {
  const { investment_id, loan_id } = existing?.plan ?? {};
  const ref = investment_id ?? loan_id;
  if (!existing || !ref || links.some((link) => link.ref === ref)) return links;
  const kind = investment_id ? "INVESTMENT" : "LOAN";
  const detail = investment_id ? "Investment" : "Loan EMI";
  const empty = { amount: null, frequency: null, next_date: null, account_id: null };
  return [{ kind, ref, name: existing.into ?? existing.name, detail, ...empty }, ...links];
}

function Fields({ existing, start: told, accounts, links: offered, onClose }: Props & { accounts: Account[]; links: RecurringLink[] }) {
  const plan = existing?.plan;
  const links = withCurrent(offered, existing).filter((link) => !existing || !paysItself(link));
  const [into, setInto] = useState(() => {
    const link = links.find((item) => item.ref === (plan?.investment_id ?? plan?.loan_id));
    return link ? keyOf(link) : NOTHING;
  });
  const link = links.find((item) => keyOf(item) === into);
  const isOwn = paysItself(link);
  const [name, setName] = useState(told?.name ?? existing?.name ?? "");
  const [amount, setAmount] = useState(typed(told?.amount ?? existing?.amount) ?? "");
  const [picked, setPicked] = useState<Id | null>(told?.account_id ?? existing?.account_id ?? null);
  const accountId = picked ?? link?.account_id ?? usualAccount(accounts) ?? accounts[0].id;
  const [start, setStart] = useState(told?.date ?? existing?.next_date ?? today());
  const [saved] = useState<Recurrence>(() => {
    const end = plan?.end_date ? ({ end: "date", endDate: plan.end_date } as const) : {};
    return plan ? { ...MONTHLY, unit: plan.interval_unit, count: plan.interval_count, repeatOn: plan.repeat_on, ...end } : MONTHLY;
  });
  const [recurrence, setRecurrence] = useState<Recurrence>({
    ...saved,
    ...(told?.interval_unit && { unit: told.interval_unit, count: told.interval_count ?? 1 }),
    // The second Monday of the month stays that, unless another day was said
    ...(told?.repeat_on && { repeatOn: told.repeat_on }),
    ...(told?.end_date && { end: "date", endDate: told.end_date }),
  });
  const [choosing, setChoosing] = useState(false);
  const [addPast, setAddPast] = useState(true);
  const [note, setNote] = useState(told?.note ?? plan?.note ?? "");
  // Until the user picks a category, it follows the name
  const [own, setOwn] = useState<Id | null | undefined>(told?.category_id ?? (plan ? plan.category_id : undefined));
  const categories = useCategories();
  const settledName = useDebounced(name.trim());
  const suggested = useQuery({
    queryKey: ["suggestion", "EXPENSE", settledName, ""],
    queryFn: () => categoriesApi.suggest(settledName, "EXPENSE"),
    enabled: own === undefined && settledName.length > 0,
  });
  const categoryId = own === undefined ? (suggested.data?.category_id ?? null) : own;

  const first = firstPurchase(recurrence, start);
  const schedule: Schedule = {
    interval_count: recurrence.count,
    interval_unit: recurrence.unit,
    repeat_on: repeatOnFor(recurrence, first),
    start_date: first,
    end_date: recurrence.end === "date" ? recurrence.endDate : null,
    installment_count: recurrence.end === "count" ? recurrence.times : null,
  };
  const isPast = !existing && !!first && first < today();
  const preview = useQuery({
    queryKey: ["recurring", "preview", schedule, amount],
    queryFn: () => recurringApi.preview({ ...schedule, amount }),
    enabled: isPast && !isOwn && Number(amount) > 0,
    placeholderData: keepPreviousData,
  });
  const past = isPast ? preview.data : undefined;

  const isNewEnd = schedule.end_date !== (plan?.end_date ?? null);
  const later = useRemoveLater("payment", existing?.ref, isNewEnd ? schedule.end_date : null, recurringApi.later);

  const pickInto = (key: string) => {
    const next = links.find((item) => keyOf(item) === key);
    setInto(key);
    if (!next || paysItself(next)) return;
    if (!name || name === link?.name) setName(next.name);
    if (!amount && next.amount) setAmount(String(Number(next.amount)));
    if (!existing && next.next_date) setStart(next.next_date);
  };

  const save = useSave<void, unknown>(
    async () => {
      if (link?.kind === "SIP") return sipsApi.change(link.ref, { account_id: accountId });
      if (link?.kind === "INSTALMENT") return assetsApi.change(link.ref, (await assetsApi.get(link.ref)).values, accountId);
      const details = {
        ...schedule,
        name: name.trim(),
        amount,
        account_id: accountId,
        note: note.trim() || null,
        investment_id: link?.kind === "INVESTMENT" ? link.ref : null,
        loan_id: link?.kind === "LOAN" ? link.ref : null,
        ...(own === undefined ? {} : { category_id: own }),
      };
      return existing ? recurringApi.change(existing.ref, { ...details, ...later.body }) : recurringApi.add({ ...details, add_past: !isPast || addPast });
    },
    onClose,
    isOwn ? "Account saved" : existing ? "Recurring payment changed" : "Recurring payment added",
  );

  const chosen = accounts.find((item) => item.id === accountId);
  const [checking, setChecking] = useState(false);
  // A new payment has nothing to compare with. One that pays itself only gets its account here.
  const before: Shown | null = existing
    ? termsOf(existing)
    : isOwn
      ? {
          amount: link!.amount,
          quantity: null,
          frequency: link!.frequency ?? "",
          end_date: null,
          account_name: accounts.find((item) => item.id === link!.account_id)?.name ?? null,
          status: "ACTIVE",
        }
      : null;
  const isSameRhythm = recurrence.unit === saved.unit && recurrence.count === saved.count && recurrence.repeatOn === saved.repeatOn;
  const after: Shown | null = before && {
    ...before,
    account_name: chosen?.name ?? null,
    ...(existing && {
      amount,
      frequency: isSameRhythm && recurrence.weekday === null && start === existing.next_date ? existing.frequency : rhythmText(recurrence, first),
      next_date: schedule.end_date && first > schedule.end_date ? null : first,
      end_date: schedule.end_date,
    }),
  };
  const accountField = (
    <Field
      label="Paid from"
      hint={
        chosen?.opened_on && first && !isOwn && first < chosen.opened_on
          ? `${chosen.name} starts on ${longDate(chosen.opened_on)}, so earlier payments don't change its balance`
          : isOwn
            ? "Past payments without an account are taken from this one too"
            : "Each payment is taken out of this account on its day"
      }
    >
      {(field) => <Choose {...field} required value={accountId} choices={accountChoices(accounts)} onChange={setPicked} />}
    </Field>
  );
  const startHint = existing
    ? "Payments already made stay as they are"
    : first !== start
      ? `The first payment is then on ${weekday(first)}, ${longDate(first)}`
      : "It can be in the past";

  const steps: Step[] = [
    {
      title: "What it is for",
      content: (
        <>
          <Field
            label="Goes into"
            hint={
              links.length
                ? "Leave it on nothing for rent, bills and subscriptions. A fixed deposit is paid only once, so it isn't in this list"
                : "Your SIPs, recurring deposits, provident funds and loans can be chosen here once you have added them"
            }
          >
            {(field) => (
              <Choose
                {...field}
                value={into}
                choices={[
                  { value: NOTHING, label: "Nothing, it is only an expense" },
                  ...links.map((item) => ({
                    value: keyOf(item),
                    label: item.name,
                    sub: [item.detail, item.amount && item.frequency && `${rupees(item.amount)} ${lowerFirst(item.frequency)}`]
                      .filter(Boolean)
                      .join(", "),
                  })),
                ]}
                onChange={pickInto}
              />
            )}
          </Field>
          {isOwn ? (
            <p className="notice">
              {link!.name} already has its own amount and dates
              {link!.next_date && `, next on ${longDate(link!.next_date)}`}. Choose the account that pays it, and each payment is taken from
              there once.
            </p>
          ) : (
            <>
              <div className="field-row">
                <Field label="Name" hint="Who or what is paid">
                  {(field) => (
                    <input
                      {...field}
                      type="text"
                      placeholder="e.g. Rent"
                      maxLength={100}
                      required
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                    />
                  )}
                </Field>
                <Field label="Amount (₹)">
                  {(field) => (
                    <NumberInput
                      {...field}
                      money
                      placeholder="e.g. 18000"
                      min="0.01"
                      step="0.01"
                      required
                      value={amount}
                      onChange={(event) => setAmount(event.target.value)}
                    />
                  )}
                </Field>
              </div>
              {link?.kind === "INVESTMENT" ? (
                <p className="hint">Each payment is added to {link.name} as a deposit, so it isn't counted as spending.</p>
              ) : (
                <CategoryPicker
                  categories={categories.data ?? []}
                  kind="EXPENSE"
                  value={categoryId}
                  onChange={setOwn}
                  none="No category"
                  hint={own === undefined ? "Filled in from the name" : undefined}
                />
              )}
              {link?.kind === "LOAN" && (
                <p className="hint">What you owe on {link.name} stays as your lender last said. Update it under Loans.</p>
              )}
            </>
          )}
        </>
      ),
    },
    {
      title: isOwn ? "Which account pays it" : "When and from where",
      content: isOwn ? (
        accountField
      ) : (
        <>
          <div className="field-row">
            <Field label={existing ? "Next payment" : "First payment"} hint={startHint}>
              {(field) => (
                <input
                  {...field}
                  type="date"
                  required
                  min={existing ? today() : undefined}
                  value={start}
                  onChange={(event) => setStart(event.target.value)}
                />
              )}
            </Field>
            <Field label="Recurrence">
              {(field) => (
                <button {...field} type="button" className="field-button" aria-haspopup="dialog" onClick={() => setChoosing(true)}>
                  {recurrenceText(recurrence, start)}
                  <Repeat size={16} aria-hidden />
                </button>
              )}
            </Field>
          </div>
          <ErrorNote error={isPast && preview.error} />
          {later.field}
          {past && !past.next_date && <p className="hint">It has already ended, so nothing is paid from today on.</p>}
          {!!past?.past_count && (
            <div>
              <label className="check">
                <input type="checkbox" checked={addPast} onChange={(event) => setAddPast(event.target.checked)} />
                Also add {past.past_count === 1 ? "the past payment" : `the ${past.past_count} past payments`}, {rupees(past.past_amount)}{" "}
                in all
              </label>
              <p className="hint">Untick it if you have added them yourself, so they aren't counted twice.</p>
            </div>
          )}
          {accountField}
          <NoteField value={note} onChange={setNote} />
        </>
      ),
    },
  ];
  return (
    <>
      <Form
        submit={isOwn ? "Save account" : existing ? "Save changes" : "Save payment"}
        onSubmit={() => (before && after && isNewTerms(before, after) ? setChecking(true) : save.mutate())}
        busy={save.isPending}
        blocked={later.blocked}
        error={checking ? null : save.error}
        steps={steps}
        saved={!!existing}
      />
      {checking && (
        <CheckPayment
          name={existing?.name ?? link!.name}
          issuer={existing?.issuer}
          before={before!}
          after={after!}
          note={isOwn ? undefined : "Payments already made stay as they are."}
          busy={save.isPending}
          error={save.error}
          onConfirm={() => save.mutate()}
          onClose={() => setChecking(false)}
        />
      )}
      {choosing && (
        <RecurrenceDialog
          value={recurrence}
          start={start}
          of="payment"
          onDone={setRecurrence}
          onClose={() => setChoosing(false)}
          canEndEarlier={!!existing}
        />
      )}
    </>
  );
}
