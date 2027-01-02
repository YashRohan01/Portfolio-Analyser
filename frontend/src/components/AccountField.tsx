import type { Id } from "../api/client";
import { type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import type { Account } from "../api/accounts";
import { balanceText, colorOf, useAccounts } from "../lib/accounts";
import { longDate } from "../lib/format";
import { type Choice, Choose } from "./Choose";
import { ErrorNote, Field } from "./ui";

/** An investment is usually paid from a bank account, so a card is never the first choice. */
export function usualAccount(accounts: Account[]): Id | null {
  const own = accounts.filter((item) => !item.closed_on && item.type !== "CREDIT_CARD");
  return (own.find((item) => item.last_used) ?? own[0])?.id ?? null;
}

/** Accounts for a list to choose from, with their colour and what is in them. */
export const accountChoices = (accounts: Account[]): Choice[] =>
  accounts.map((item) => ({ value: item.id, label: item.name, sub: balanceText(item), color: colorOf(item) }));

const NONE = "none";

type Options = {
  /** What was saved before: an account, or null when none was chosen. Left out for something new. */
  saved?: Id | null;
  /** For something new, instead of the account that was used last. Null starts on `without`. */
  start?: Id | null;
  /** Names the choice of no account where that is nothing to warn about, such as money that never was in one. */
  without?: string;
};

type FieldOptions = {
  hint?: ReactNode;
  /** The day of the payment, to say when it is too old to change the balance. */
  date?: string;
  /** "No account" is then no answer. */
  required?: boolean;
};

const NO_ACCOUNT = "No balance changes without an account, so your total wealth and financial health will be less accurate";

/** Which account pays for an investment, or gets the money from it. Choosing none is allowed, with a warning. */
export function useAccountChoice({ saved, start, without }: Options) {
  const accounts = useAccounts();
  const [picked, setPicked] = useState<Id | null>();
  const list = accounts.data ?? [];
  const usable = list.filter((item) => !item.closed_on || item.id === saved);
  const first = saved !== undefined ? saved : start !== undefined ? start : usualAccount(list);
  const id = picked !== undefined ? picked : first;
  const chosen = usable.find((item) => item.id === id);

  const field = (label: string, { hint, date, required }: FieldOptions = {}) => {
    if (accounts.error) return <ErrorNote error={accounts.error} />;
    if (accounts.data && !usable.length) {
      return (
        <p className="hint">
          <Link to="/accounts">Add a bank account</Link> first if you want this to change its balance.
        </p>
      );
    }
    const isOld = chosen?.opened_on && date && date < chosen.opened_on;
    const text = isOld ? `${chosen.name} starts on ${longDate(chosen.opened_on!)}, so this doesn't change its balance` : hint;
    return (
      <Field label={label} hint={text} check={accounts.data && id === null && !without && !required ? NO_ACCOUNT : undefined}>
        {(props) => (
          <Choose
            {...props}
            // Nothing is saved without an account by accident
            data-problem={
              accounts.isPending
                ? "Your accounts are still loading. Try again in a moment."
                : required && id === null
                  ? "Choose one of your accounts."
                  : undefined
            }
            required={required}
            value={id ?? NONE}
            choices={[
              ...accountChoices(usable),
              { value: NONE, label: accounts.isPending ? "Loading your accounts…" : (without ?? "No account") },
            ]}
            onChange={(value) => setPicked(value === NONE ? null : value)}
          />
        )}
      </Field>
    );
  };
  return { id, name: chosen?.name ?? null, field, hasAccounts: usable.length > 0 };
}
