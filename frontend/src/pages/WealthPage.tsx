import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { BellRing, CalendarDays, ChartLine, ChartPie, Landmark, Layers, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { Account } from "../api/accounts";
import { entriesApi } from "../api/entries";
import type { Slice } from "../api/portfolio";
import { type Attention, type Wealth, type WealthPart, wealthApi } from "../api/wealth";
import { AccountForm } from "../components/AccountForm";
import { AddMoney } from "../components/AddMoney";
import { Donut } from "../components/Donut";
import { Page } from "../components/Layout";
import { LineChart, type Series } from "../components/LineChart";
import { Loans, showLoans } from "../components/Loans";
import { usePeriod } from "../components/PeriodPicker";
import { useRange } from "../components/RangePicker";
import { Segments } from "../components/Segments";
import { Handoff, useKnown } from "../components/Skeleton";
import { SpendingBars } from "../components/SpendingBars";
import { Button, Empty, ErrorNote, Title } from "../components/ui";
import { ACCOUNT_TYPES, accountColors, useAccounts } from "../lib/accounts";
import { ASSET_NAMES } from "../lib/assets";
import { useKept } from "../lib/place";
import { monthYear, rupees, share, signedRupees, tone } from "../lib/format";
import { accountsOutline, of, spendingOutline, together, wealthOutline, wealthTimelineOutline } from "../lib/outlines";

const EVERYTHING = together({ wealth: wealthOutline, accounts: accountsOutline });

/** Everything owned less everything owed, and what needs a look. */
export function WealthPage() {
  const [adding, setAdding] = useState(false);
  const wealth = useQuery({ queryKey: ["wealth"], queryFn: wealthApi.get });
  const accounts = useAccounts();
  const known = useKnown(accounts.data, accountsOutline);
  const everything = useMemo(
    () => (wealth.data && !accounts.isPending ? { wealth: wealth.data, accounts: accounts.data ?? [] } : undefined),
    [wealth.data, accounts.data, accounts.isPending],
  );
  const hasOpen = (accounts: Account[]) => accounts.some((item) => !item.closed_on);
  return (
    <Page
      title="Wealth"
      lead="Everything you own less everything you owe."
      actions={
        hasOpen(known) ? (
          <AddMoney />
        ) : (
          <Button kind="primary" onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden />
            Add account
          </Button>
        )
      }
    >
      <ErrorNote error={wealth.error} />
      <Handoff data={everything} outline={EVERYTHING} error={wealth.error} what="your wealth">
        {({ wealth, accounts }) => <Everything wealth={wealth} hasAccounts={hasOpen(accounts)} />}
      </Handoff>
      {adding && <AccountForm onClose={() => setAdding(false)} />}
    </Page>
  );
}

function Everything({ wealth, hasAccounts }: { wealth: Wealth; hasAccounts: boolean }) {
  const isEmpty = !wealth.parts.length && !hasAccounts;
  return (
    <>
      {isEmpty ? (
        <Empty
          icon={Landmark}
          title="Start with what you have"
          steps={[
            "Press “Add account” at the top right for each bank account, card, wallet and your cash, with what is in it now.",
            "Add your funds, stocks and deposits under Investments. Their value is looked up for you.",
            "Add any loan below. This page then shows your true total and how it changes.",
          ]}
        >
          <Link to="/portfolio">Go to investments</Link>
        </Empty>
      ) : (
        <>
          <Total wealth={wealth} />
          {wealth.attention.length > 0 && <ToDo items={wealth.attention} />}
          <div className="split">
            <OverTime />
            <MadeOf parts={wealth.parts} />
          </div>
          {hasAccounts && (
            <div className="halves">
              <ThisMonth month={wealth.month} />
              <Spent />
            </div>
          )}
        </>
      )}
      <Loans />
    </>
  );
}

function Total({ wealth }: { wealth: Wealth }) {
  const change = Number(wealth.change);
  const added = Number(wealth.newly_added);
  const owed = Number(wealth.cards) + Number(wealth.loans);
  return (
    <div className="stack">
      <dl className="stats">
        <div>
          <dt>Total wealth</dt>
          <dd>{rupees(wealth.total)}</dd>
          <dd>Everything you own less what you owe</dd>
        </div>
        <div>
          <dt>This month</dt>
          <dd className={tone(change)}>{change ? signedRupees(change) : "No change"}</dd>
          <dd>Change in your total wealth</dd>
        </div>
        <div>
          <dt>Investments</dt>
          <dd>{rupees(wealth.investments)}</dd>
          <dd>Funds, stocks, deposits and more</dd>
        </div>
        <div>
          <dt>In your accounts</dt>
          <dd>{rupees(wealth.accounts)}</dd>
          <dd className={owed ? "warn" : undefined}>{owed ? `You owe ${rupees(owed)}` : "You owe nothing"}</dd>
        </div>
      </dl>
      {added !== 0 && (
        <p className="hint">Accounts and loans that you added to the app this month ({signedRupees(added)}) aren't counted as a change.</p>
      )}
    </div>
  );
}

const DO: Record<Attention["kind"], { label: string; to: (ref: string | null) => string | null }> = {
  CATEGORY: { label: "Sort them", to: () => "/spending" },
  PAYMENT: { label: "Open payments", to: () => "/recurring" },
  SIP: { label: "Open SIP", to: (ref) => `/sips/${ref}` },
  NO_ACCOUNT: { label: "Choose account", to: (ref) => `/sips/${ref}` },
  INSTALMENT: { label: "Open deposit", to: (ref) => `/assets/${ref}` },
  SAVINGS: { label: "Move it", to: (ref) => `/assets/${ref}` },
  EMI: { label: "See loans", to: () => null },
  CARD_BILL: { label: "Open card", to: (ref) => `/accounts/${ref}` },
  LOW_BALANCE: { label: "Open account", to: (ref) => `/accounts/${ref}` },
};
const FEW = 5;

function ToDo({ items }: { items: Attention[] }) {
  const [all, setAll] = useState(false);
  return (
    <section className="card">
      <Title icon={BellRing}>Needs attention</Title>
      <ul className="to-do">
        {(all ? items : items.slice(0, FEW)).map((item) => {
          const { label, to } = DO[item.kind];
          const target = to(item.ref);
          return (
            <li key={`${item.kind}-${item.ref}-${item.text}`} className={item.is_urgent ? "urgent" : ""}>
              <span>{item.text}</span>
              {target ? (
                <Link to={target}>{label}</Link>
              ) : (
                <button type="button" className="text-button plain" onClick={showLoans}>
                  {label}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {items.length > FEW && !all && (
        <div>
          <Button onClick={() => setAll(true)}>Show all {items.length}</Button>
        </div>
      )}
    </section>
  );
}

const LINES: Series[] = [
  { key: "total", name: "Total wealth", color: "var(--primary)" },
  { key: "accounts", name: "Accounts", color: "var(--series-3)" },
  { key: "investments", name: "Investments", color: "var(--series-1)" },
  { key: "owed", name: "Owed", color: "var(--series-7)", dashed: true },
];

function OverTime() {
  const { since, until, picker } = useRange();
  const timeline = useQuery({
    queryKey: ["wealth-timeline", since, until],
    queryFn: () => wealthApi.timeline({ since, until }),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={ChartLine}>Wealth over time</Title>
        {picker}
      </div>
      <ErrorNote error={timeline.error} />
      <Handoff data={timeline.data} outline={wealthTimelineOutline} error={timeline.error}>
        {(rows) => {
          // A line that is always zero says nothing
          const lines = LINES.filter(({ key }) => key === "total" || rows.some((point) => point[key as "owed"]));
          return rows.length ? (
            <LineChart label="Wealth over time" rows={rows} series={lines} height={400} />
          ) : (
            <p className="hint">Nothing to show for this period.</p>
          );
        }}
      </Handoff>
    </section>
  );
}

const SPLITS = [
  { value: "kind", label: "Type" },
  { value: "name", label: "Each one" },
] as const;

const KIND_NAMES: Record<string, string> = {
  ...ASSET_NAMES,
  ...Object.fromEntries(ACCOUNT_TYPES.map((item) => [item.value, item.label])),
};

/** What is owned, added up by type or one by one, the largest first. */
export function toSlices(parts: WealthPart[], by: "kind" | "name"): Slice[] {
  const sums = new Map<string, number>();
  for (const part of parts) {
    const name = by === "kind" ? (KIND_NAMES[part.kind] ?? part.kind) : part.name;
    sums.set(name, (sums.get(name) ?? 0) + Number(part.value));
  }
  const whole = [...sums.values()].reduce((sum, value) => sum + value, 0);
  return [...sums]
    .sort((one, other) => other[1] - one[1])
    .map(([name, value]) => ({ name, value: String(value), share: String(value / whole) }));
}

function MadeOf({ parts }: { parts: WealthPart[] }) {
  const [by, setBy] = useKept<"kind" | "name">("made of", "kind");
  const owned = parts.filter((part) => Number(part.value) > 0);
  const owed = parts.filter((part) => Number(part.value) < 0);
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={Layers}>What it's made of</Title>
        <Segments label="Split by" options={SPLITS} value={by} onChange={setBy} />
      </div>
      {owned.length > 0 ? (
        <Donut slices={toSlices(owned, by)} label="What you own" unit="you own" />
      ) : (
        <p className="hint">Nothing in your accounts or investments yet. What you add shows up here with its share.</p>
      )}
      {owed.length > 0 && (
        <div className="stack">
          <h3>You owe</h3>
          <ul className="owed-list">
            {owed.map((part) => (
              <li key={`${part.group}-${part.ref}`}>
                <span className="bar-name">
                  {part.group === "LOANS" ? (
                    <button type="button" className="text-button plain" onClick={showLoans}>
                      {part.name}
                    </button>
                  ) : (
                    <Link to={`/accounts/${part.ref}`}>{part.name}</Link>
                  )}
                </span>
                <span className="num">{rupees(-Number(part.value))}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function ThisMonth({ month }: { month: Wealth["month"] }) {
  const left = Number(month.left);
  const income = Number(month.income);
  const whole = Math.max(income, Number(month.spent) + Math.max(Number(month.invested), 0));
  const rows = [
    { name: "Came in", value: income },
    { name: "Spent", value: Number(month.spent) },
    { name: Number(month.invested) < 0 ? "Back from investments" : "Invested", value: Math.abs(Number(month.invested)) },
  ];
  return (
    <section className="card">
      <Title icon={CalendarDays}>{monthYear(month.since)} so far</Title>
      <dl className="totals">
        <div className="lead">
          <dt>{left < 0 ? "More went out than came in" : "Left over"}</dt>
          <dd>{rupees(Math.abs(left))}</dd>
        </div>
      </dl>
      <ul className="bars">
        {rows.map((row) => (
          <li key={row.name}>
            <span className="bar-name">{row.name}</span>
            <span className="num bar-value">{rupees(row.value)}</span>
            <span className="num">{income > 0 && share(row.value / income)}</span>
            <span className="bar-track">{row.value > 0 && <i style={{ width: `${Math.min(100, (row.value / whole) * 100)}%` }} />}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const GROUPS = [
  { value: "by_category", label: "Category" },
  { value: "by_payee", label: "Payee" },
  { value: "by_account", label: "Account" },
] as const;

function Spent() {
  const { since, until, isValid, picker } = usePeriod();
  const [group, setGroup] = useKept<(typeof GROUPS)[number]["value"]>("spent by", "by_category");
  const spending = useQuery({
    queryKey: ["spending", since, until],
    queryFn: () => entriesApi.spending({ since, until }),
    enabled: isValid,
    placeholderData: keepPreviousData,
  });
  const accounts = useAccounts();
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={ChartPie}>Where it went</Title>
        <Segments label="Split spending by" options={GROUPS} value={group} onChange={setGroup} />
      </div>
      {picker}
      <ErrorNote error={spending.error} />
      <Handoff data={spending.data} outline={of(spendingOutline, "wealth")} error={spending.error}>
        {(spending) => {
          const parts = spending[group].filter((part) => Number(part.amount)).slice(0, FEW);
          return parts.length ? (
            <SpendingBars parts={parts} colors={group === "by_account" ? accountColors(parts, accounts.data) : undefined} />
          ) : (
            <p className="hint">No expenses in this period. Add one with the buttons at the top, or by speaking.</p>
          );
        }}
      </Handoff>
      <p>
        <Link to="/spending">See all spending</Link>
      </p>
    </section>
  );
}
