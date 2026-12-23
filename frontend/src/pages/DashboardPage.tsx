import type { Id } from "../api/client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChartPie, Landmark, Plus, TrendingUp } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type Account, accountsApi } from "../api/accounts";
import { entriesApi } from "../api/entries";
import { AccountForm } from "../components/AccountForm";
import { AccountPickCards } from "../components/AccountCards";
import { AddMoney } from "../components/AddMoney";
import { Choose } from "../components/Choose";
import { LastRecords } from "../components/LastRecords";
import { Page } from "../components/Layout";
import { LineChart } from "../components/LineChart";
import { PlannedPayments } from "../components/PlannedPayments";
import { Against, SpendingRing } from "../components/SpendingRing";
import { Handoff, useKnown } from "../components/Skeleton";
import { Button, Empty, ErrorNote, Field, Title } from "../components/ui";
import { useAccounts } from "../lib/accounts";
import { longDate, rupees, share } from "../lib/format";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { type Period, PERIODS, periodDates } from "../lib/range";
import { accountsOutline, of, spendingOutline, trendOutline } from "../lib/outlines";

/** The first page: the money in the accounts and what goes in and out from day to day. Investments are not on it. */
export function DashboardPage() {
  const [adding, setAdding] = useState(false);
  const accounts = useAccounts();
  const known = useKnown(accounts.data, accountsOutline);
  const isOpen = (item: Account) => !item.closed_on;
  return (
    <Page
      title="Dashboard"
      lead="The money in your accounts, and what goes in and out from day to day."
      actions={
        known.some(isOpen) ? (
          <AddMoney />
        ) : (
          <Button kind="primary" onClick={() => setAdding(true)}>
            <Plus size={16} aria-hidden />
            Add account
          </Button>
        )
      }
    >
      <ErrorNote error={accounts.error} />
      <Handoff data={accounts.data} outline={accountsOutline} error={accounts.error} what="your accounts">
        {(accounts) =>
          accounts.some(isOpen) ? (
            <Everyday accounts={accounts.filter(isOpen)} />
          ) : (
            <Empty
              icon={Landmark}
              title="Start with the accounts you pay from"
              steps={[
                "Press “Add account” at the top right for your bank account, card, wallet or cash, with what is in it now.",
                "Add what you spend and receive, typed or spoken.",
                "Come back here to see your balance, where the money goes and what is due next.",
              ]}
            >
              <Link to="/portfolio">Go to your investments</Link>
            </Empty>
          )
        }
      </Handoff>
      {adding && <AccountForm onClose={() => setAdding(false)} />}
    </Page>
  );
}

function Everyday({ accounts }: { accounts: Account[] }) {
  const [kept, setChosen] = useKept<Id[]>("accounts", []);
  const [period, setPeriod] = useKept<Period>("period", "30D");
  const chosen = kept.filter((id) => accounts.some((item) => item.id === id));
  const { since, until } = periodDates(period);
  const name = PERIODS.find((item) => item.value === period)!.label;
  const looked = accounts.filter((item) => !chosen.length || chosen.includes(item.id));
  return (
    <>
      <section className="stack">
        <div className="section-head">
          <p className="hint">
            {chosen.length
              ? `Showing ${looked.map((item) => item.name).join(", ")}.`
              : "Showing all accounts. Tick one or more to see only those."}{" "}
            {chosen.length > 0 && (
              <button type="button" className="text-button" onClick={() => setChosen([])}>
                Show all accounts
              </button>
            )}
          </p>
          <div className="toolbar">
            <Field label="Period">{(field) => <Choose {...field} value={period} choices={PERIODS} onChange={setPeriod} />}</Field>
          </div>
        </div>
        <AccountPickCards accounts={accounts} chosen={chosen} onChange={setChosen} />
      </section>
      <div className="split">
        <Balance accounts={looked} since={since} until={until} />
        <Expenses accounts={chosen} since={since} until={until} period={name} />
      </div>
      <div className="halves">
        <LastRecords accounts={chosen} since={since} until={until} period={name} />
        <PlannedPayments accounts={chosen} />
      </div>
    </>
  );
}

type PartProps = { since: string; until: string };

/** What the accounts hold together. A card is owed, not held, so it is said beside the balance and never mixed in. */
function Balance({ accounts, since, until }: PartProps & { accounts: Account[] }) {
  const cards = accounts.filter((item) => item.type === "CREDIT_CARD");
  const own = accounts.filter((item) => item.type !== "CREDIT_CARD");
  const isOwed = !own.length;
  const ids = (isOwed ? cards : own).map((item) => item.id);
  const trend = useQuery({
    queryKey: ["trend", ids, since, until],
    queryFn: () => accountsApi.trend({ account_id: ids, since, until }),
    placeholderData: keepPreviousData,
  });
  const sign = isOwed ? -1 : 1;
  const owed = -cards.reduce((sum, item) => sum + Math.min(0, Number(item.balance)), 0);
  return (
    <section className="card">
      <div className="section-head">
        <div>
          <Title icon={TrendingUp}>{isOwed ? "Owed on cards" : "Balance"}</Title>
          <span className="hint">
            Today, in {accounts.length === 1 ? accounts[0].name : counted((isOwed ? cards : own).length, isOwed ? "card" : "account")}
          </span>
        </div>
        {!isOwed && owed > 0 && <span className="hint">You owe {rupees(owed)} on cards</span>}
      </div>
      <ErrorNote error={trend.error} />
      <Handoff data={trend.data} outline={trendOutline} error={trend.error}>
        {(data) => {
          const change = sign * Number(data.change);
          const start = Math.abs(Number(data.before) + Number(data.added));
          const isGood = isOwed ? change < 0 : change > 0;
          return (
            <>
              <p className="big-figure">
                <strong>{rupees(sign * Number(data.now))}</strong>
                <span className={change ? (isGood ? "sub up" : "sub down") : "sub"}>
                  {change
                    ? `${rupees(Math.abs(change))} ${change > 0 ? "more" : "less"} than on ${longDate(since)}`
                    : `The same as on ${longDate(since)}`}
                  {change !== 0 && start > 0 && `, ${change > 0 ? "+" : "−"}${share(Math.abs(change) / start)}`}
                </span>
              </p>
              <LineChart
                label="Balance over time"
                rows={data.points.map((point) => ({ date: point.date, balance: sign * point.balance }))}
                series={[{ key: "balance", name: isOwed ? "Owed" : "Balance", color: "var(--series-1)" }]}
                height={Math.min(window.innerWidth < 900 ? 260 : 430, Math.max(200, window.innerHeight * 0.6))}
                area
                waiting={trend.isPlaceholderData}
              />
              {Number(data.added) !== 0 && (
                <p className="hint">{rupees(data.added)} came with accounts that start within this period. It isn't counted as a change.</p>
              )}
            </>
          );
        }}
      </Handoff>
    </section>
  );
}

/** What was spent, next to the period before, and as a ring that opens into subcategories. */
function Expenses({ accounts, since, until, period }: PartProps & { accounts: Id[]; period: string }) {
  const spending = useQuery({
    queryKey: ["spending", since, until, accounts],
    queryFn: () => entriesApi.spending({ since, until, account_id: accounts }),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="card">
      <div>
        <Title icon={ChartPie}>Expenses</Title>
        <span className="hint">{period}</span>
      </div>
      <ErrorNote error={spending.error} />
      <Handoff data={spending.data} outline={of(spendingOutline, "dashboard", accounts)} error={spending.error}>
        {(data) => (
          <>
            <p className="big-figure">
              <strong>{rupees(data.total)}</strong>
              <Against now={data.total} before={data.previous} />
            </p>
            <SpendingRing spending={data} single={accounts.length === 1} />
            {Number(data.total) > 0 ? (
              <Link to="/spending">See all spending</Link>
            ) : (
              <p className="hint">Nothing was spent in this period.</p>
            )}
          </>
        )}
      </Handoff>
    </section>
  );
}
