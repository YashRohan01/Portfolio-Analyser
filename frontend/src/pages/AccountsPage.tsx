import { Landmark, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Account, AccountType } from "../api/accounts";
import { AccountForm } from "../components/AccountForm";
import { AddMoney } from "../components/AddMoney";
import { DueDate } from "../components/DueDate";
import { Page } from "../components/Layout";
import { CardSkeleton, Handoff } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Button, Empty, ErrorNote, Fold } from "../components/ui";
import { accountDetails, balanceText, useAccounts } from "../lib/accounts";
import { rupees } from "../lib/format";

const total = (accounts: Account[]) => accounts.reduce((sum, item) => sum + Number(item.balance), 0);

export function AccountsPage() {
  const [adding, setAdding] = useState(false);
  const accounts = useAccounts();
  const add = (
    <Button kind={accounts.data?.length ? "plain" : "primary"} onClick={() => setAdding(true)}>
      <Plus size={16} aria-hidden />
      Add account
    </Button>
  );
  return (
    <Page
      title="Accounts"
      actions={
        <>
          {!!accounts.data?.length && <AddMoney />}
          {add}
        </>
      }
    >
      <ErrorNote error={accounts.error} />
      {!accounts.error && (
        <Handoff ready={!!accounts.data} what="your accounts" skeleton={<CardSkeleton rows={5} />}>
          {() =>
            accounts.data!.length ? (
              <Accounts accounts={accounts.data!} />
            ) : (
              <Empty
                icon={Landmark}
                title="Start with the account you use most"
                steps={[
                  "Press “Add account” at the top right and enter the balance your bank shows now.",
                  "Add your cards, wallets and cash the same way, so nothing is missing from the total.",
                  "Add what you spend, by typing or speaking. Each account then shows its own statement.",
                ]}
              >
                <p>Only you enter these. The app never connects to your bank.</p>
              </Empty>
            )
          }
        </Handoff>
      )}
      {adding && <AccountForm onClose={() => setAdding(false)} />}
    </Page>
  );
}

const GROUPS: { title: string; types: AccountType[] }[] = [
  { title: "In the bank", types: ["SALARY", "SAVINGS", "CURRENT"] },
  { title: "Cards", types: ["CREDIT_CARD"] },
  { title: "Cash and wallets", types: ["CASH", "WALLET"] },
];

function Accounts({ accounts }: { accounts: Account[] }) {
  const open = accounts.filter((item) => !item.closed_on);
  const closed = accounts.filter((item) => item.closed_on);
  const money = open.filter((item) => Number(item.balance) >= 0);
  const owed = open.filter((item) => Number(item.balance) < 0);
  const groups = GROUPS.map(({ title, types }) => ({ title, items: open.filter((item) => types.includes(item.type)) })).filter(
    ({ items }) => items.length > 0,
  );
  return (
    <>
      <section className="card">
        <dl className="totals">
          <div className="lead">
            <dt>In your accounts</dt>
            <dd>{rupees(total(money))}</dd>
          </div>
          <div>
            <dt>Owed</dt>
            <dd>{owed.length ? rupees(-total(owed)) : "Nothing"}</dd>
          </div>
        </dl>
      </section>
      {groups.length > 0 && (
        <section className="card">
          {groups.map(({ title, items }) => (
            <div key={title} className="stack">
              <h2>{title}</h2>
              <AccountTable accounts={items} />
            </div>
          ))}
        </section>
      )}
      {closed.length > 0 && (
        <Fold card title="Closed accounts" summary={closed.map((item) => item.name).join(", ")}>
          <AccountTable accounts={closed} />
        </Fold>
      )}
    </>
  );
}

function AccountTable({ accounts }: { accounts: Account[] }) {
  return (
    <Table
      size="small"
      rows={accounts}
      rowKey={(item) => item.id}
      columns={[
        {
          label: "Account",
          bare: true,
          cell: (item) => (
            <>
              <Link to={`/accounts/${item.id}`}>{item.name}</Link>
              <span className="sub">{accountDetails(item)}</span>
            </>
          ),
        },
        accounts.some((item) => item.closed_on || item.is_low || item.next_due) && {
          label: "Status",
          cell: (item) => {
            if (item.closed_on) return <span className="chip">Closed</span>;
            if (item.is_low) return <span className="chip chip-wait">Low balance</span>;
            return item.next_due ? (
              <>
                <span className="sub">Bill due</span>
                <DueDate date={item.next_due} verb="Due" />
              </>
            ) : (
              ""
            );
          },
        },
        {
          label: "Balance",
          kind: "number",
          cell: (item) => (
            <>
              {balanceText(item)}
              {item.credit_limit && <span className="sub">{rupees(item.available)} left to spend</span>}
            </>
          ),
        },
      ]}
    />
  );
}
