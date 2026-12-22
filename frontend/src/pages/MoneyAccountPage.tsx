import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { type Account, accountsApi } from "../api/accounts";
import { AccountForm, BalanceForm } from "../components/AccountForm";
import { AddMoney } from "../components/AddMoney";
import { DueDate } from "../components/DueDate";
import { HoldButton } from "../components/HoldButton";
import { Page } from "../components/Layout";
import { LineChart } from "../components/LineChart";
import { useEntryActions } from "../components/MoneyTable";
import { Pager } from "../components/Pager";
import { useRange } from "../components/RangePicker";
import { Bone, CardSkeleton, PageSkeleton } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Button, Empty, ErrorNote } from "../components/ui";
import { accountDetails, balanceText } from "../lib/accounts";
import { holdingLink } from "../lib/assets";
import { longDate, rupees, rupeesExact, tone } from "../lib/format";
import { useSave } from "../lib/useSave";

const PARENT = { to: "/accounts", label: "Accounts" };
const PAGE = 30;

export function MoneyAccountPage() {
  const id = Number(useParams().id);
  const account = useQuery({ queryKey: ["account", id], queryFn: () => accountsApi.get(id) });
  if (!account.data) {
    return (
      <Page title="Account" parent={PARENT}>
        {account.error ? <ErrorNote error={account.error} /> : <PageSkeleton />}
      </Page>
    );
  }
  return (
    <Page key={id} title={account.data.name} parent={PARENT} actions={!account.data.closed_on && <AddMoney accountId={id} />}>
      <Summary account={account.data} />
      <History account={account.data} />
      <Statement account={account.data} />
    </Page>
  );
}

function Summary({ account }: { account: Account }) {
  const [open, setOpen] = useState<"edit" | "correct" | null>(null);
  const go = useNavigate();
  const close = useSave(accountsApi.close, undefined, `${account.name} closed`);
  const reopen = useSave(accountsApi.reopen, undefined, `${account.name} reopened`);
  const remove = useSave(accountsApi.remove, undefined, `${account.name} deleted`);
  return (
    <section className="card">
      {account.is_low && (
        <p className="notice">
          Low balance: {account.name} has {rupees(account.balance)}, less than the {rupees(account.low_balance)} you chose.
        </p>
      )}
      <dl className="totals">
        <div className="lead">
          <dt>{Number(account.balance) < 0 ? "Owed now" : "Balance"}</dt>
          <dd>{rupeesExact(Math.abs(Number(account.balance)))}</dd>
        </div>
        {account.credit_limit && (
          <div>
            <dt>Left to spend</dt>
            <dd>{rupees(account.available)}</dd>
          </div>
        )}
        {account.next_due && (
          <div>
            <dt>Bill due</dt>
            <dd>
              <DueDate date={account.next_due} />
            </dd>
          </div>
        )}
      </dl>
      <dl className="facts">
        <div>
          <dt>Account</dt>
          <dd>{accountDetails(account)}</dd>
        </div>
        {account.upi_ids.length > 0 && (
          <div>
            <dt>UPI IDs</dt>
            <dd>{account.upi_ids.join(", ")}</dd>
          </div>
        )}
        <div>
          <dt>Started with</dt>
          <dd>
            {rupees(account.opening_balance)}
            {account.type === "CREDIT_CARD" && " owed"} on {longDate(account.opened_on)}
          </dd>
        </div>
        {account.statement_day && (
          <div>
            <dt>Statement</dt>
            <dd>Day {account.statement_day} of the month</dd>
          </div>
        )}
        {account.closed_on && (
          <div>
            <dt>Closed</dt>
            <dd>{longDate(account.closed_on)}</dd>
          </div>
        )}
      </dl>
      <ErrorNote error={close.error ?? reopen.error ?? remove.error} />
      <div className="actions">
        {!account.closed_on && <Button onClick={() => setOpen("correct")}>Correct balance</Button>}
        <Button onClick={() => setOpen("edit")}>Edit details</Button>
        {account.closed_on ? (
          <Button onClick={() => reopen.mutate(account.id)} disabled={reopen.isPending}>
            Reopen
          </Button>
        ) : (
          <Button onClick={() => close.mutate(account.id)} disabled={close.isPending}>
            Close account
          </Button>
        )}
        <HoldButton
          className="button button-danger"
          disabled={remove.isPending}
          onConfirm={() => remove.mutate(account.id, { onSuccess: () => go("/accounts") })}
        >
          Hold to delete
        </HoldButton>
      </div>
      {open === "edit" && <AccountForm existing={account} onClose={() => setOpen(null)} />}
      {open === "correct" && <BalanceForm account={account} onClose={() => setOpen(null)} />}
    </section>
  );
}

function History({ account }: { account: Account }) {
  const { since, until, picker } = useRange();
  const isCard = account.type === "CREDIT_CARD";
  const history = useQuery({
    queryKey: ["account-history", account.id, since, until],
    queryFn: () => accountsApi.history(account.id, { since, until }),
    placeholderData: keepPreviousData,
  });
  const name = isCard ? "Owed" : "Balance";
  return (
    <section className="card">
      <div className="section-head">
        <h2>{name} over time</h2>
        {picker}
      </div>
      <ErrorNote error={history.error} />
      {history.isPending && <Bone height={16} />}
      {history.data && (
        <LineChart
          label={`${name} over time`}
          height={240}
          rows={history.data.map((point) => ({ date: point.date, balance: isCard ? -point.balance : point.balance }))}
          series={[{ key: "balance", name, color: "var(--series-1)" }]}
        />
      )}
      {history.data?.length === 0 && <p className="hint">Nothing to show for this period.</p>}
    </section>
  );
}

function Statement({ account }: { account: Account }) {
  const [offset, setOffset] = useState(0);
  const { actions, form } = useEntryActions();
  const page = useQuery({
    queryKey: ["statement", account.id, offset],
    queryFn: () => accountsApi.statement(account.id, { limit: PAGE, offset }),
    placeholderData: keepPreviousData,
  });
  if (page.error) return <ErrorNote error={page.error} />;
  if (!page.data) return <CardSkeleton rows={6} />;
  if (!page.data.total) {
    return (
      <Empty title="Nothing here yet">
        <p>Everything that goes in and out of this account will be listed here with the balance after it.</p>
      </Empty>
    );
  }
  return (
    <section className="card">
      <div className="section-head">
        <h2>Statement</h2>
        <span className="hint">{page.data.total} in total</span>
      </div>
      {form}
      <Table
        size="medium"
        rows={page.data.items}
        rowKey={(line) => `${line.source}-${line.ref}-${line.on}-${line.amount}`}
        columns={[
          {
            label: "What",
            bare: true,
            cell: (line) => (
              <>
                {holdingLink(line.source, line.ref) ? <Link to={holdingLink(line.source, line.ref)!}>{line.label}</Link> : line.label}
                {(line.entry?.category_name || line.entry?.note) && (
                  <span className="sub">
                    {[line.entry.category_name, line.entry.note !== line.label && line.entry.note].filter(Boolean).join(", ")}
                  </span>
                )}
              </>
            ),
          },
          { label: "Date", cell: (line) => longDate(line.on) },
          {
            label: "Amount",
            kind: "number",
            tone: (line) => (Number(line.amount) > 0 ? tone(line.amount) : ""),
            cell: (line) => `${Number(line.amount) > 0 ? "+" : ""}${rupeesExact(line.amount)}`,
          },
          { label: "Balance", kind: "number", cell: (line) => balanceText(line) },
          { label: "Actions", kind: "actions", cell: (line) => line.entry && actions(line.entry) },
        ]}
      />
      <Pager offset={offset} size={PAGE} total={page.data.total} onChange={setOffset} />
    </section>
  );
}
