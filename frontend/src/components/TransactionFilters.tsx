import { type LucideIcon, SlidersHorizontal } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import type { Id } from "../api/client";
import type { Narrowing } from "../api/transactions";
import { useAccounts } from "../lib/accounts";
import { today } from "../lib/format";
import { accountsOutline } from "../lib/outlines";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { accountChoices } from "./AccountField";
import { Choose, ChooseMany } from "./Choose";
import { periodDates } from "./PeriodPicker";
import { useKnown } from "./Skeleton";
import { Button, Field, Title } from "./ui";

const PERIODS = [
  { value: "ALL", label: "Any time" },
  { value: "THIS", label: "This month" },
  { value: "LAST", label: "Last month" },
  { value: "3M", label: "3 months" },
  { value: "YEAR", label: "This year" },
  { value: "CUSTOM", label: "Custom dates" },
] as const;

type Filled = {
  text: string;
  accounts: Id[];
  period: (typeof PERIODS)[number]["value"];
  since: string;
  until: string;
  lowest: string;
  highest: string;
};
const NOTHING: Filled = { text: "", accounts: [], period: "ALL", since: "", until: "", lowest: "", highest: "" };

/** Half an answer, such as "12.", isn't asked for yet. */
const amount = (typed: string) => (/^\d{1,13}(\.\d{1,2})?$/.test(typed) ? typed : undefined);

function asked({ text, accounts, period, since, until, lowest, highest }: Filled): Narrowing {
  const dates = period === "ALL" ? {} : period === "CUSTOM" ? { since, until } : periodDates(period, today());
  const all = { q: text.trim(), account_id: accounts, ...dates, lowest: amount(lowest), highest: amount(highest) };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value?.length));
}

/** The filters that all lists of transactions share. `extra` are those of one list. `day` is filled in at first. */
export function useTransactionFilters(day?: string | null) {
  const [filled, setFilled] = useKept<Filled>("filters", day ? { ...NOTHING, period: "CUSTOM", since: day, until: day } : NOTHING);
  const [open, setOpen] = useState(false); // only matters on a phone, where the rest is folded away
  const id = useId();
  const accounts = useKnown(useAccounts().data, accountsOutline);
  const { text, since, until, lowest, highest, ...picked } = filled;
  // What is typed settles first. What is picked counts at once
  const typed = useDebounced(JSON.stringify({ text, since, until, lowest, highest }));
  const narrowing = asked({ ...picked, ...JSON.parse(typed) });
  const change = (next: Partial<Filled>) => setFilled({ ...filled, ...next });
  const input = (name: "text" | "since" | "until" | "lowest" | "highest") => ({
    value: filled[name],
    onChange: (event: { target: { value: string } }) => change({ [name]: event.target.value }),
  });
  const isBackwards = since && until && since > until;
  const isUpsideDown = lowest && highest && Number(lowest) > Number(highest);
  const fields = (extra: ReactNode, hasSearch = true) => (
    <section className="card filters" role="search" aria-label="Find transactions">
      {hasSearch && (
        <Field label="Search" className="filter-search">
          {(field) => (
            <input {...field} type="search" maxLength={100} placeholder="Name, note, category, account or amount" {...input("text")} />
          )}
        </Field>
      )}
      {accounts.length > 0 && (
        <Field label="Accounts">
          {(field) => (
            <ChooseMany
              {...field}
              all="All accounts"
              values={filled.accounts}
              choices={accountChoices(accounts)}
              onChange={(values) => change({ accounts: values })}
            />
          )}
        </Field>
      )}
      <Button className="filter-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={16} aria-hidden />
        {open ? "Fewer filters" : "More filters"}
      </Button>
      <div id={id} className={open ? "filter-rest is-open" : "filter-rest"}>
        {extra}
        <Field label="Dates">
          {(field) => <Choose {...field} value={filled.period} choices={PERIODS} onChange={(period) => change({ period })} />}
        </Field>
        {filled.period === "CUSTOM" && (
          <>
            <Field label="From">{(field) => <input {...field} type="date" max={today()} {...input("since")} />}</Field>
            <Field label="To" check={isBackwards ? "This is before the first date, so nothing fits." : undefined}>
              {(field) => <input {...field} type="date" max={today()} {...input("until")} />}
            </Field>
          </>
        )}
        <Field label="Amount from (₹)">
          {(field) => <input {...field} type="number" inputMode="decimal" min="0" step="0.01" placeholder="e.g. 100" {...input("lowest")} />}
        </Field>
        <Field label="Amount to (₹)" check={isUpsideDown ? "This is less than the lowest amount, so nothing fits." : undefined}>
          {(field) => (
            <input {...field} type="number" inputMode="decimal" min="0" step="0.01" placeholder="e.g. 5000" {...input("highest")} />
          )}
        </Field>
      </div>
    </section>
  );
  return { narrowing, isNarrowed: Object.keys(narrowing).length > 0, fields, clear: () => setFilled(NOTHING) };
}

type FoundProps = {
  icon: LucideIcon;
  title: string;
  total: number;
  isNarrowed: boolean;
  onClear: () => void;
  /** Said when nothing fits. */
  tip: string;
  children: ReactNode;
};

/** The list below the filters, with how much was found and the way back to all of it. */
export function Found({ icon, title, total, isNarrowed, onClear, tip, children }: FoundProps) {
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={icon}>{title}</Title>
        <span className="toolbar">
          <span className="hint" aria-live="polite">
            {total} {isNarrowed ? "found" : "in total"}
          </span>
          {isNarrowed && <Button onClick={onClear}>Clear filters</Button>}
        </span>
      </div>
      {total === 0 ? <p className="hint">Nothing here fits all the filters. {tip}</p> : children}
    </section>
  );
}
