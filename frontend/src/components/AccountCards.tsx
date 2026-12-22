import { Check, CircleCheck } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Account } from "../api/accounts";
import { balanceText, colorName, colorOf, typeName, useAccounts } from "../lib/accounts";
import { longDate, rupees } from "../lib/format";
import { DueDate } from "./DueDate";
import { Logo } from "./Logo";

export const Dot = ({ color }: { color: string }) => <i className="dot" style={{ background: color }} aria-hidden />;

/** The name of an account with its colour before it. */
export function AccountName({ id, name }: { id: number; name: string }) {
  const account = useAccounts().data?.find((item) => item.id === id);
  return (
    <span className="with-dot">
      {account && <Dot color={colorOf(account)} />}
      {name}
    </span>
  );
}

const SHORT: Partial<Record<Account["type"], string>> = { SAVINGS: "Savings", SALARY: "Salary", CURRENT: "Current", WALLET: "Wallet" };

type CardData = Pick<Account, "name" | "bank" | "last4" | "type" | "balance"> & Partial<Account>;

/** One account as a card with its own colour. `title` and `foot` differ between the list and the preview. */
export function AccountCard({ account, color, title, foot }: { account: CardData; color: string; title?: ReactNode; foot?: ReactNode }) {
  const balance = Number(account.balance);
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
      </div>
      <div className="account-money">
        <div>
          <span className="sub">{balance < 0 ? "Amount owed" : "Balance"}</span>
          <strong>{rupees(Math.abs(balance))}</strong>
          {account.credit_limit && account.available && <span className="sub">{rupees(account.available)} left to spend</span>}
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
  return (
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
          />
        </li>
      ))}
    </ul>
  );
}

type PickProps = { accounts: Account[]; chosen: number[]; onChange: (chosen: number[]) => void };

const toggled = (chosen: number[], id: number) => (chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id]);

/** Which accounts to look at, as a row of small buttons. None chosen means all. */
export function AccountPicks({ accounts, chosen, onChange }: PickProps) {
  return (
    <div className="picks" role="group" aria-label="Accounts">
      <button type="button" className="pick" aria-pressed={!chosen.length} onClick={() => onChange([])}>
        {!chosen.length && <Check size={16} aria-hidden />}
        All accounts
      </button>
      {accounts.map((item) => {
        const isChosen = chosen.includes(item.id);
        return (
          <button key={item.id} type="button" className="pick" aria-pressed={isChosen} onClick={() => onChange(toggled(chosen, item.id))}>
            {isChosen && <Check size={16} aria-hidden />}
            <Dot color={colorOf(item)} />
            {item.name}
          </button>
        );
      })}
    </div>
  );
}

/** The same choice as cards that also show what is in each account. */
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
            <b>{item.name}</b>
            <span className="sub">{typeName(item.type)}</span>
            <strong>{balanceText(item)}</strong>
            {isChosen && <CircleCheck size={16} aria-hidden />}
          </button>
        );
      })}
    </div>
  );
}
