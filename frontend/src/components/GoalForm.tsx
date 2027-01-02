import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type FormStart, typed } from "../api/formStart";
import { type Goal, type GoalChoice, type GoalDetail, type GoalInput, type GoalKind, goalsApi, type LinkInput, type ReturnKind } from "../api/goals";
import { dayAfter, rupees, today } from "../lib/format";
import { GOAL_KINDS, returnChoices } from "../lib/goals";
import { useDebounced } from "../lib/useDebounced";
import { useSave } from "../lib/useSave";
import { Choose } from "./Choose";
import { useReturns } from "./ExpectedReturns";
import { Form, type Step } from "./Form";
import { GoalChip, GoalProgress } from "./GoalStatus";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { Dialog, ErrorNote, Field, Loading } from "./ui";
import { NumberInput } from "./NumberInput";

type Props = { existing?: GoalDetail; /** Said in the chat. */ start?: FormStart; onClose: () => void; onSaved?: (goal: GoalDetail) => void };

/** Something that counts, with what is shown about it. */
type Picked = LinkInput & Pick<GoalChoice, "name" | "detail" | "value" | "each_month"> & Partial<GoalChoice>;

const keyOf = (item: { asset_type: string; ref: string }) => `${item.asset_type} ${item.ref}`;
const plain = (value: string | null) => (value === null ? null : String(Number(value)));
const isFree = (item: GoalChoice) => Number(item.free_share ?? item.free_amount) > 0;

/** A goal in three steps: what for, what counts, and what is added each month. */
export function GoalForm({ existing, start, onClose, onSaved }: Props) {
  const [kind, setKind] = useState<GoalKind | "">(existing?.kind ?? "");
  const [name, setName] = useState(start?.name ?? existing?.name ?? "");
  const [amount, setAmount] = useState(typed(start?.amount ?? existing?.target_amount) ?? "");
  const [day, setDay] = useState(start?.date ?? start?.end_date ?? existing?.target_date ?? "");
  const [inflation, setInflation] = useState(existing ? String(Number(existing.inflation)) : "6");
  const [picked, setPicked] = useState<Picked[]>(
    () => existing?.links.map((link) => ({ ...link, share: plain(link.share), amount: plain(link.amount) })) ?? [],
  );
  const [monthly, setMonthly] = useState(existing && Number(existing.monthly) ? String(Number(existing.monthly)) : "");
  const [ownIn, setOwnIn] = useState<ReturnKind | null>(existing?.monthly_in ?? null);
  const largest = [...picked].sort((a, b) => Number(b.value) - Number(a.value))[0];
  const monthlyIn = ownIn ?? largest?.returns ?? "DEBT";

  const pickKind = (next: GoalKind) => {
    const label = (value: string) => GOAL_KINDS.find((item) => item.value === value)?.label;
    if (!name || name === label(kind)) setName(next === "OTHER" ? "" : label(next)!);
    // What is owed doesn't rise with prices
    if (next === "LOAN" && inflation === "6") setInflation("0");
    if (kind === "LOAN" && inflation === "0") setInflation("6");
    setKind(next);
  };
  const input: GoalInput = {
    kind: kind || "OTHER",
    name: name.trim(),
    target_amount: amount,
    target_date: day,
    inflation,
    monthly: monthly || "0",
    monthly_in: monthlyIn,
    links: picked.map(({ asset_type, ref, share, amount, counts_regular }) => ({ asset_type, ref, share, amount, counts_regular })),
  };
  const save = useSave<void, GoalDetail | void>(
    () => (existing ? goalsApi.change(existing.id, input) : goalsApi.add(input)),
    (saved) => {
      onClose();
      if (saved) onSaved?.(saved);
    },
    existing ? "Goal changed" : "Goal added",
  );

  const steps: Step[] = [
    {
      title: "The target",
      content: (
        <>
          <div className="field-row">
            <Field label="What is it for?">
              {(field) => <Choose<GoalKind | ""> {...field} required value={kind} choices={GOAL_KINDS} onChange={(next) => pickKind(next as GoalKind)} />}
            </Field>
            <Field label="Name">
              {(field) => (
                <input
                  {...field}
                  type="text"
                  placeholder="e.g. Flat in Pune"
                  maxLength={60}
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              )}
            </Field>
          </div>
          <Field label="Amount (₹)" hint="What it would cost today. Kosh adds the rise in prices">
            {(field) => (
              <NumberInput
                {...field}
                money
                placeholder="e.g. 1000000"
                min="0.01"
                step="0.01"
                required
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            )}
          </Field>
          <div className="field-row">
            <Field label="Needed on">
              {(field) => (
                <input
                  {...field}
                  type="date"
                  required
                  min={day === existing?.target_date ? undefined : dayAfter(today())}
                  max="2100-01-01"
                  value={day}
                  onChange={(event) => setDay(event.target.value)}
                />
              )}
            </Field>
            <Field label="Prices rise by (% a year)" hint="Use 0 if the amount is fixed, as for a loan">
              {(field) => (
                <NumberInput
                  {...field}
                  placeholder="e.g. 6"
                  min="0"
                  max="30"
                  step="0.01"
                  required
                  value={inflation}
                  onChange={(event) => setInflation(event.target.value)}
                />
              )}
            </Field>
          </div>
        </>
      ),
    },
    { title: "What counts", content: <WhatCounts picked={picked} onChange={setPicked} goalId={existing?.id} /> },
    {
      title: "Each month",
      content: (
        <EachMonth input={input} goalId={existing?.id ?? null} picked={picked}>
          <div className="field-row">
            <Field label="Other money each month (₹), optional" hint="Besides the SIPs and payments that count already">
              {(field) => (
                <NumberInput
                  {...field}
                  money
                  placeholder="e.g. 5000"
                  min="0"
                  step="0.01"
                  value={monthly}
                  onChange={(event) => setMonthly(event.target.value)}
                />
              )}
            </Field>
            <MonthlyIn value={monthlyIn} onChange={setOwnIn} />
          </div>
        </EachMonth>
      ),
    },
  ];
  return (
    <Dialog title={existing ? `Edit ${existing.name}` : "Add goal"} onClose={onClose} form steady>
      <Form
        submit={existing ? "Save changes" : "Save goal"}
        onSubmit={() => save.mutate(undefined)}
        busy={save.isPending}
        error={save.error}
        steps={steps}
        saved={!!existing}
      />
    </Dialog>
  );
}

function MonthlyIn({ value, onChange }: { value: ReturnKind; onChange: (value: ReturnKind) => void }) {
  const rates = useReturns();
  return (
    <Field label="It goes into" hint="Kosh uses the return you expect of it">
      {(field) => <Choose {...field} value={value} choices={returnChoices(rates.data)} onChange={onChange} />}
    </Field>
  );
}

function WhatCounts({ picked, onChange, goalId }: { picked: Picked[]; onChange: (picked: Picked[]) => void; goalId?: string }) {
  const [text, setText] = useState("");
  const query = useDebounced(text.trim());
  const choices = usePages(["goal-choices", goalId, query], (page) => goalsApi.choices({ ...page, text: query, goal_id: goalId }));
  const known = new Map(choices.data?.items.map((item) => [keyOf(item), item]));
  const others = choices.data?.items.filter((item) => !picked.some((other) => keyOf(other) === keyOf(item))) ?? [];
  const change = (item: Picked, next: Partial<Picked>) => onChange(picked.map((other) => (other === item ? { ...item, ...next } : other)));
  const pick = (item: GoalChoice) =>
    onChange([...picked, { ...item, share: plain(item.free_share), amount: plain(item.free_amount), counts_regular: true }]);
  return (
    <>
      <p className="hint">Tick what you have put aside for this. You can also save the goal without anything and choose later.</p>
      {picked.length > 0 && (
        <ul className="pick-lines">
          {picked.map((item) => {
            const free = known.get(keyOf(item)) ?? item;
            const isAccount = item.asset_type === "ACCOUNT";
            const most = plain((isAccount ? free.free_amount : free.free_share) ?? null) ?? (isAccount ? undefined : "100");
            return (
              <li key={keyOf(item)} className="goal-pick">
                <Choice item={item} checked onToggle={() => onChange(picked.filter((other) => other !== item))} />
                <Field
                  label={isAccount ? "Amount that counts (₹)" : "Share that counts (%)"}
                  hint={most && (isAccount ? `${rupees(most)} is free` : `${most}% is free`)}
                >
                  {(field) => (
                    <NumberInput
                      {...field}
                      money={isAccount}
                      placeholder={isAccount ? "e.g. 50000" : "e.g. 50"}
                      data-title={isAccount ? `Amount in ${item.name}` : `Share of ${item.name}`}
                      min="0.01"
                      max={isAccount ? undefined : most}
                      step="0.01"
                      required
                      value={(isAccount ? item.amount : item.share) ?? ""}
                      onChange={(event) => change(item, isAccount ? { amount: event.target.value } : { share: event.target.value })}
                    />
                  )}
                </Field>
                {Number(free.each_month) > 0 && (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={item.counts_regular}
                      onChange={(event) => change(item, { counts_regular: event.target.checked })}
                    />
                    The SIPs and payments into it count too
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Field label="Find an investment or account">
        {(field) => (
          <input
            {...field}
            type="search"
            autoComplete="off"
            placeholder="e.g. flexi cap"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
      <ErrorNote error={choices.error} />
      {choices.isPending && !choices.error && <Loading what="what you have" />}
      {choices.data && !choices.data.total && (
        <p className="hint">
          {query ? "Nothing you have matches those words." : "Add an investment or an account first. Then it can count for this goal."}
        </p>
      )}
      <ul className="pick-lines">
        {others.map((item) => (
          <li key={keyOf(item)}>
            <Choice item={item} isOff={!isFree(item)} onToggle={() => pick(item)} />
          </li>
        ))}
      </ul>
      {choices.pager}
    </>
  );
}

type ChoiceProps = { item: Pick<Picked, "name" | "detail" | "value" | "each_month">; checked?: boolean; isOff?: boolean; onToggle: () => void };

function Choice({ item, checked = false, isOff, onToggle }: ChoiceProps) {
  const monthly = Number(item.each_month) > 0 && `${rupees(item.each_month)} a month goes in`;
  return (
    <label className="choice">
      <input type="checkbox" checked={checked} disabled={isOff} onChange={onToggle} />
      <span>
        <WithLogo name={item.name}>
          {item.name}
          <span className="sub">{[item.detail, rupees(item.value), monthly].filter(Boolean).join(", ")}</span>
          {isOff && <span className="sub">All of it counts for other goals</span>}
        </WithLogo>
      </span>
    </label>
  );
}

type EachMonthProps = { input: GoalInput; goalId: string | null; picked: Picked[]; children: React.ReactNode };

/** The last step shows the result before anything is saved. */
function EachMonth({ input, goalId, picked, children }: EachMonthProps) {
  const body = useDebounced(JSON.stringify({ ...input, goal_id: goalId }));
  const result = useQuery<Goal>({
    queryKey: ["goals", "preview", body],
    queryFn: () => goalsApi.preview(JSON.parse(body)),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const flowing = picked.filter((item) => item.counts_regular && Number(item.each_month) > 0);
  return (
    <>
      {flowing.length > 0 && (
        <p className="hint">
          {result.data ? rupees(Number(result.data.each_month) - Number(result.data.monthly)) : "Money"} a month already goes in through{" "}
          {flowing.map((item) => item.name).join(", ")}.
        </p>
      )}
      {children}
      <ErrorNote error={result.error} />
      {result.data && !result.error && (
        <div className="goal-result" aria-live="polite">
          <p>
            <GoalChip goal={result.data} />
          </p>
          <GoalProgress goal={result.data} />
          <p className="hint">An estimate with the returns you expect, not a promise.</p>
        </div>
      )}
    </>
  );
}
