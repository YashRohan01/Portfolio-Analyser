import type { Id } from "../api/client";
import { type CSSProperties, type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import { type Account, accountsApi } from "../api/accounts";
import { balanceText, colorName, colorOf, showsLeft, typeName, useAccounts } from "../lib/accounts";
import { longDate, rupees } from "../lib/format";
import { useSave } from "../lib/useSave";
import { AccountForm } from "./AccountForm";
import { DueDate } from "./DueDate";
import { Logo } from "./Logo";
import { RowActions } from "./RowActions";
import { useGhost } from "./Skeleton";
import { ErrorNote } from "./ui";

export const Dot = ({ color }: { color: string }) => <i className="dot" style={{ background: color }} aria-hidden />;

/** The name of an account with its colour before it. */
export function AccountName({ id, name }: { id: Id; name: string }) {
  const account = useAccounts().data?.find((item) => item.id === id);
  const isGhost = useGhost();
  return (
    <span className="with-dot">
      {(account || isGhost) && <Dot color={account ? colorOf(account) : ""} />}
      {name}
    </span>
  );
}

/** The account of a purchase or sale, under what it is about. The line is there before its name is known. */
export function AccountLine({ id }: { id: Id | null }) {
  const account = useAccounts().data?.find((item) => item.id === id);
  return id && <span className="sub">{account ? <AccountName id={account.id} name={account.name} /> : "Bank account"}</span>;
}

const SHORT: Partial<Record<Account["type"], string>> = { SAVINGS: "Savings", SALARY: "Salary", CURRENT: "Current", WALLET: "Wallet" };

type CardData = Pick<Account, "name" | "bank" | "last4" | "type" | "balance"> & Partial<Account>;

type CardProps = { account: CardData; color: string; title?: ReactNode; foot?: ReactNode; menu?: ReactNode };

/** One account as a card with its own colour. `title`, `foot` and `menu` differ between the list and the preview. */
export function AccountCard({ account, color, title, foot, menu }: CardProps) {
  const balance = Number(account.balance);
  const left = Number(account.credit_limit) + balance;
  const isLeft = showsLeft(account);
  const status = account.closed_on ? (
    <span className="hint">Closed on {longDate(account.closed_on)}</span>
  ) : account.is_low ? (
    <span className="chip chip-wait">Low balance</span>
  ) : (
    account.next_due && <DueDate date={account.next_due} verb="Due" />
  );
  return (
    <div className="account-card" style={{ "--color": color } as CSSProperties}>
      <div className="account-name">
        <Logo name={account.bank ?? (account.name || "Your account")} />
        <div>
          <h3>
            <Dot color={color} />
            {title ?? account.name}
          </h3>
          <span className="sub">{[account.bank, account.last4 && `ending ${account.last4}`].filter(Boolean).join(", ")}</span>
        </div>
        <span className="chip">{SHORT[account.type] ?? typeName(account.type)}</span>
        {menu}
      </div>
      <div className="account-money">
        <div>
          <span className="sub">{isLeft ? "Credit left" : balance < 0 ? "Amount owed" : "Balance"}</span>
          <strong>{rupees(isLeft ? left : balance)}</strong>
          {!!account.credit_limit && <span className="sub">{isLeft ? balanceText({ balance: account.balance }) : `${rupees(left)} left to spend`}</span>}
        </div>
        {status}
      </div>
      <div className="account-foot">
        <span>Colour: {colorName(color)}</span>
        {foot}
      </div>
    </div>
  );
}

export function AccountCards({ accounts }: { accounts: Account[] }) {
  const [editing, setEditing] = useState<Account | null>(null);
  const remove = useSave(
    (account: Account) => accountsApi.remove(account.id),
    undefined,
    ({ name }) => `${name} deleted`,
  );
  return (
    <>
      <ErrorNote reveal error={remove.error} />
      {editing && <AccountForm existing={editing} onClose={() => setEditing(null)} />}
      <ul className="account-cards">
        {accounts.map((item) => (
          <li key={item.id}>
            <AccountCard
              account={item}
              color={colorOf(item)}
              title={<Link to={`/accounts/${item.id}`}>{item.name}</Link>}
              foot={
                <Link to={`/spending?account=${item.id}`} aria-label={`View spending from ${item.name}`}>
                  View spending
                </Link>
              }
              menu={
                <RowActions of={item.name} onEdit={() => setEditing(item)} onDelete={() => remove.mutate(item)} busy={remove.isPending} />
              }
            />
          </li>
        ))}
      </ul>
    </>
  );
}

type PickProps = { accounts: Account[]; chosen: Id[]; onChange: (chosen: Id[]) => void };

const toggled = (chosen: Id[], id: Id) => (chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id]);

/** Accounts to tick, as cards that show what is in each. */
export function AccountPickCards({ accounts, chosen, onChange }: PickProps) {
  return (
    <div className="account-picks" role="group" aria-label="Accounts">
      {accounts.map((item) => {
        const isChosen = chosen.includes(item.id);
        return (
          <button
            key={item.id}
            type="button"
            className="account-pick"
            style={{ "--color": colorOf(item) } as CSSProperties}
            aria-pressed={isChosen}
            onClick={() => onChange(toggled(chosen, item.id))}
          >
            <span className="account-pick-name">
              <Logo name={item.bank ?? item.name} />
              <span>
                <b>{item.name}</b>
                <span className="sub">{typeName(item.type)}</span>
              </span>
            </span>
            <strong>{balanceText(item)}</strong>
            <i className="mark mark-check" aria-hidden />
          </button>
        );
      })}
    </div>
  );
}
