import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChartLine, ChartPie, ReceiptIndianRupee, ReceiptText } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { type Account, accountsApi } from "../api/accounts";
import { entriesApi } from "../api/entries";
import { Dot } from "../components/AccountCards";
import { AccountForm, BalanceForm } from "../components/AccountForm";
import { AddMoney } from "../components/AddMoney";
import { fullName } from "../components/CategoryChoices";
import { DownloadStatement } from "../components/DownloadStatement";
import { ImportStatement } from "../components/ImportStatement";
import { RecurringMark } from "../components/RecurringMark";
import { DueDate } from "../components/DueDate";
import { HoldButton } from "../components/HoldButton";
import { Page } from "../components/Layout";
import { LineChart } from "../components/LineChart";
import { usePages } from "../components/Pager";
import { usePeriod } from "../components/PeriodPicker";
import { useRange } from "../components/RangePicker";
import { Handoff, useKnown } from "../components/Skeleton";
import { Against, SpendingRing } from "../components/SpendingRing";
import { useStatementActions } from "../components/StatementActions";
import { Table } from "../components/Table";
import { Button, Empty, Ending, ErrorNote, Fold, Title } from "../components/ui";
import { accountDetails, balanceText, colorName, colorOf, showsLeft } from "../lib/accounts";
import { holdingLink } from "../lib/assets";
import { longDate, rupees, rupeesExact, timeOfDay, tone } from "../lib/format";
import { useSave } from "../lib/useSave";
import { accountOutline, historyOutline, of, spendingOutline, statementOutline } from "../lib/outlines";

const PARENT = { to: "/accounts", label: "Accounts" };

export function MoneyAccountPage() {
  const id = useParams().id!;
  const account = useQuery({ queryKey: ["account", id], queryFn: () => accountsApi.get(id) });
  const outline = accountOutline(id);
  const known = useKnown(account.data, outline);
  if (account.error && !account.data) {
    return (
      <Page title="Account" parent={PARENT}>
        <ErrorNote error={account.error} />
      </Page>
    );
  }
  return (
    <Page
      key={id}
      title={known.name}
      waiting={!account.data && "Account"}
      parent={PARENT}
      actions={!known.closed_on && <AddMoney accountId={id} />}
    >
      <Handoff data={account.data} outline={outline} what="the account">
        {(account) => (
          <>
            <Summary account={account} />
            <History account={account} />
            <Spent account={account} />
            <Statement account={account} />
            <Endings account={account} />
          </>
        )}
      </Handoff>
    </Page>
  );
}

function Summary({ account }: { account: Account }) {
  const [open, setOpen] = useState<"edit" | "correct" | null>(null);
  const isLeft = showsLeft(account);
  return (
    <section className="card">
      {account.is_low && (
        <p className="notice">
          Low balance: {account.name} has {rupees(account.balance)}, less than the {rupees(account.low_balance)} you chose.
        </p>
      )}
      <dl className="totals">
        <div className="lead">
          <dt>{isLeft ? "Credit left" : Number(account.balance) < 0 ? "Owed now" : "Balance"}</dt>
          <dd>{rupeesExact(isLeft ? account.available : account.balance)}</dd>
        </div>
        {account.credit_limit && (
          <div>
            <dt>{isLeft ? "Owed now" : "Credit left"}</dt>
            <dd>{rupees(isLeft ? account.balance : account.available)}</dd>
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
        <div>
          <dt>Colour</dt>
          <dd className="with-dot">
            <Dot color={colorOf(account)} />
            {colorName(colorOf(account))}
          </dd>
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
            {account.opened_on
              ? `${balanceText({ balance: String(Number(account.opening_balance) * (account.type === "CREDIT_CARD" ? -1 : 1) || 0) })} on ${longDate(account.opened_on)}`
              : "No amount given, so the balance follows its statements and transactions"}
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
      <div className="actions">
        <Button onClick={() => setOpen("edit")}>Edit details</Button>
        {!account.closed_on && <Button onClick={() => setOpen("correct")}>Correct balance</Button>}
      </div>
      {open === "edit" && <AccountForm existing={account} onClose={() => setOpen(null)} />}
      {open === "correct" && <BalanceForm account={account} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Closing and deleting, away from the buttons for everyday use. */
function Endings({ account }: { account: Account }) {
  const go = useNavigate();
  const close = useSave(accountsApi.close, undefined, `${account.name} closed`);
  const reopen = useSave(accountsApi.reopen, undefined, `${account.name} reopened`);
  const remove = useSave(accountsApi.remove, undefined, `${account.name} deleted`);
  return (
    <Fold card title={account.closed_on ? "Reopen or delete" : "Close or delete"}>
      <ErrorNote error={close.error ?? reopen.error ?? remove.error} />
      <div className="endings">
        {account.closed_on ? (
          <Ending text="Lets you choose it in forms again.">
            <Button onClick={() => reopen.mutate(account.id)} disabled={reopen.isPending}>
              Reopen
            </Button>
          </Ending>
        ) : (
          <Ending text="For an account you no longer use. It leaves the forms, and its history stays.">
            <Button onClick={() => close.mutate(account.id)} disabled={close.isPending}>
              Close account
            </Button>
          </Ending>
        )}
        <Ending text="Removes an account added by mistake. This can't be undone.">
          <HoldButton
            className="button button-danger"
            disabled={remove.isPending}
            onConfirm={() => remove.mutate(account.id, { onSuccess: () => go("/accounts") })}
          >
            Hold to delete
          </HoldButton>
        </Ending>
      </div>
    </Fold>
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
        <Title icon={ChartLine}>{name} over time</Title>
        {picker}
      </div>
      <ErrorNote error={history.error} />
      <Handoff data={history.data} outline={of(historyOutline, account.id)} error={history.error}>
        {(points) =>
          points.length ? (
            <LineChart
              label={`${name} over time`}
              height={240}
              rows={points.map((point) => ({ date: point.date, balance: isCard ? -point.balance : point.balance }))}
              series={[{ key: "balance", name, color: colorOf(account) }]}
            />
          ) : (
            <p className="hint">Nothing to show for this period.</p>
          )
        }
      </Handoff>
    </section>
  );
}

/** What this account paid for, by category and subcategory. */
function Spent({ account }: { account: Account }) {
  const { since, until, isValid, picker } = usePeriod();
  const spending = useQuery({
    queryKey: ["spending", since, until, [account.id]],
    queryFn: () => entriesApi.spending({ since, until, account_id: [account.id] }),
    enabled: isValid,
    placeholderData: keepPreviousData,
  });
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={ChartPie}>
          Spent from <span className="is-data">{account.name}</span>
        </Title>
        {picker}
      </div>
      <ErrorNote error={spending.error} />
      <Handoff data={spending.data} outline={of(spendingOutline, account.id)} error={spending.error}>
        {(spending) => (
          <>
            <p className="big-figure">
              <strong>{rupees(spending.total)}</strong>
              <Against now={spending.total} before={spending.previous} />
            </p>
            {Number(spending.total) > 0 ? (
              <SpendingRing spending={spending} single />
            ) : (
              <p className="hint">Nothing was spent from {account.name} in this period. Choose a longer one above.</p>
            )}
          </>
        )}
      </Handoff>
    </section>
  );
}

function Statement({ account }: { account: Account }) {
  const { actions, form } = useStatementActions();
  const page = usePages(["statement", account.id], (filter) => accountsApi.statement(account.id, filter));
  if (page.error) return <ErrorNote error={page.error} />;
  return (
    <Handoff data={page.data} outline={of(statementOutline, account.id)}>
      {({ items, total }) =>
        total === 0 ? (
          <Empty
            icon={ReceiptIndianRupee}
            title="Its statement starts with the first transaction"
            steps={
              account.closed_on
                ? undefined
                : [
                    "Add what you spend, receive or move with the button at the top right, or import a statement from your bank.",
                    "Choose this account in your SIPs and other investments, and their payments come in by themselves.",
                    "Compare the balance after each line with your bank, and correct it above if it differs.",
                  ]
            }
            action={!account.closed_on && <ImportStatement accountId={account.id} />}
          />
        ) : (
          <section className="card">
            <div className="section-head">
              <div>
                <Title icon={ReceiptText}>Statement</Title>
                <span className="hint">{total} in total</span>
              </div>
              <div className="actions">
                {!account.closed_on && <ImportStatement accountId={account.id} />}
                <DownloadStatement account={account} />
              </div>
            </div>
            {form}
            <Table
              size="medium"
              rows={items}
              rowKey={(line) => `${line.source}-${line.ref}-${line.on}-${line.amount}`}
              columns={[
                {
                  label: "What",
                  bare: true,
                  cell: (line) => (
                    <>
                      {holdingLink(line.source, line.ref) ? <Link to={holdingLink(line.source, line.ref)!}>{line.label}</Link> : line.label}
                      {line.is_recurring && <RecurringMark />}
                      {(line.entry?.category_name || line.entry?.note) && (
                        <span className="sub">
                          {[
                            fullName(line.entry.category_name, line.entry.subcategory_name),
                            line.entry.note !== line.label && line.entry.note,
                          ]
                            .filter(Boolean)
                            .join(", ")}
                        </span>
                      )}
                    </>
                  ),
                },
                {
                    label: "Date",
                    brief: "under",
                    cell: (line) => (
                      <>
                        {longDate(line.on)}
                        {line.entry?.entry_time && <span className="sub">{timeOfDay(line.entry.entry_time)}</span>}
                      </>
                    ),
                  },
                {
                  label: "Amount",
                  brief: "value",
                  kind: "number",
                  tone: (line) => tone(line.amount),
                  cell: (line) => `${Number(line.amount) > 0 ? "+" : ""}${rupeesExact(line.amount)}`,
                },
                { label: "Balance", kind: "number", cell: (line) => balanceText({ ...account, balance: line.balance }) },
                { label: "Actions", kind: "actions", cell: actions },
              ]}
            />
            {page.pager}
          </section>
        )
      }
    </Handoff>
  );
}
