import { CreditCard, Landmark, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Account } from "../api/accounts";
import { AccountForm } from "../components/AccountForm";
import { AddMoney } from "../components/AddMoney";
import { DueDate } from "../components/DueDate";
import { Page } from "../components/Layout";
import { CardSkeleton, Handoff } from "../components/Skeleton";
import { Stat } from "../components/Stats";
import { Table } from "../components/Table";
import { Button, Empty, ErrorNote } from "../components/ui";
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
              <Empty title="No accounts yet">
                <p>Add your bank accounts, credit cards, UPI wallets and cash with what is in them now. Then add what you spend.</p>
              </Empty>
            )
          }
        </Handoff>
      )}
      {adding && <AccountForm onClose={() => setAdding(false)} />}
    </Page>
  );
}

function Accounts({ accounts }: { accounts: Account[] }) {
  const open = accounts.filter((item) => !item.closed_on);
  const closed = accounts.filter((item) => item.closed_on);
  const money = open.filter((item) => Number(item.balance) >= 0);
  const owed = open.filter((item) => Number(item.balance) < 0);
  return (
    <>
      <dl className="stats">
        <Stat icon={Landmark} name="In your accounts" value={rupees(total(money))}>
          in {money.length} {money.length === 1 ? "account" : "accounts"}
        </Stat>
        <Stat icon={CreditCard} name="Owed" value={rupees(-total(owed))}>
          {owed.length ? `on ${owed.map((item) => item.name).join(", ")}` : "nothing to pay"}
        </Stat>
      </dl>
      <section className="card">
        <h2>Your accounts</h2>
        <AccountTable accounts={open} />
      </section>
      {closed.length > 0 && (
        <section className="card">
          <h2>Closed accounts</h2>
          <AccountTable accounts={closed} />
        </section>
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
        {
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
