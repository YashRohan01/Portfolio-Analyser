import { Landmark, Plus } from "lucide-react";
import { useState } from "react";
import type { Account, AccountType } from "../api/accounts";
import { AccountCards } from "../components/AccountCards";
import { AccountForm } from "../components/AccountForm";
import { AddMoney } from "../components/AddMoney";
import { Page } from "../components/Layout";
import { Handoff, useKnown } from "../components/Skeleton";
import { Button, Empty, ErrorNote, Fold, Title } from "../components/ui";
import { useAccounts } from "../lib/accounts";
import { dueText, isSoon } from "../lib/due";
import { longDate, rupees } from "../lib/format";
import { counted } from "../lib/parts";
import { accountsOutline } from "../lib/outlines";

const total = (accounts: Account[]) => accounts.reduce((sum, item) => sum + Number(item.balance), 0);

export function AccountsPage() {
  const [adding, setAdding] = useState(false);
  const accounts = useAccounts();
  const known = useKnown(accounts.data, accountsOutline);
  const add = (
    <Button kind={known.length ? "plain" : "primary"} onClick={() => setAdding(true)}>
      <Plus size={16} aria-hidden />
      Add account
    </Button>
  );
  return (
    <Page
      title="Accounts"
      lead="The colour of each card follows it into your spending filters and charts."
      actions={
        <>
          {known.length > 0 && <AddMoney />}
          {add}
        </>
      }
    >
      <ErrorNote error={accounts.error} />
      <Handoff data={accounts.data} outline={accountsOutline} error={accounts.error} what="your accounts">
        {(accounts) =>
          accounts.length ? (
            <Accounts accounts={accounts} />
          ) : (
            <Empty
              icon={Landmark}
              title="Start with the account you use most"
              steps={[
                "Press “Add account” at the top right and give it a name. Everything else is optional.",
                "Import its statement or add transactions, and its balance follows.",
                "Add your cards, wallets and cash the same way, so nothing is missing from the total.",
              ]}
            >
              <p>Only you enter these. The app never connects to your bank.</p>
            </Empty>
          )
        }
      </Handoff>
      {adding && <AccountForm onClose={() => setAdding(false)} />}
    </Page>
  );
}

const GROUPS: { title: string; types: AccountType[] }[] = [
  { title: "Bank accounts", types: ["SALARY", "SAVINGS", "CURRENT"] },
  { title: "Credit cards", types: ["CREDIT_CARD"] },
  { title: "Cash and wallets", types: ["CASH", "WALLET"] },
];

function Accounts({ accounts }: { accounts: Account[] }) {
  const open = accounts.filter((item) => !item.closed_on);
  const closed = accounts.filter((item) => item.closed_on);
  const money = open.filter((item) => Number(item.balance) >= 0);
  const owed = open.filter((item) => Number(item.balance) < 0);
  const cards = owed.filter((item) => item.type === "CREDIT_CARD");
  const [nextBill] = owed
    .flatMap((item) => (item.next_due ? [{ ...item, next_due: item.next_due }] : []))
    .sort((one, other) => one.next_due.localeCompare(other.next_due));
  const groups = GROUPS.map(({ title, types }) => ({ title, items: open.filter((item) => types.includes(item.type)) })).filter(
    ({ items }) => items.length > 0,
  );
  return (
    <>
      <dl className="stats">
        <div>
          <dt>In your accounts</dt>
          <dd>{rupees(total(money))}</dd>
          <dd>Across {counted(money.length, "account")}</dd>
        </div>
        <div>
          <dt>What I owe</dt>
          <dd>{owed.length ? rupees(total(owed)) : "Nothing"}</dd>
          {!nextBill && cards.length > 0 && <dd>On {counted(cards.length, "credit card")}</dd>}
          {nextBill && (
            <dd className={isSoon(nextBill.next_due) ? "warn" : undefined}>
              {nextBill.name} is {dueText(nextBill.next_due, "due") ?? `due on ${longDate(nextBill.next_due)}`}
            </dd>
          )}
        </div>
        <div>
          <dt>Left after what you owe</dt>
          <dd>{rupees(total(open))}</dd>
          <dd>Balances less everything owed</dd>
        </div>
      </dl>
      {groups.map(({ title, items }) => (
        <section key={title} className="stack">
          <div className="section-head">
            <Title icon={Landmark}>{title}</Title>
            <span className="hint">{total(items) < 0 ? `Total owed ${rupees(total(items))}` : `Total ${rupees(total(items))}`}</span>
          </div>
          <AccountCards accounts={items} />
        </section>
      ))}
      {closed.length > 0 && (
        <Fold card title="Closed accounts" summary={closed.map((item) => item.name).join(", ")}>
          <AccountCards accounts={closed} />
        </Fold>
      )}
    </>
  );
}
