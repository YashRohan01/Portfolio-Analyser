import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { type Account, type AccountType, accountsApi, type CardShows } from "../api/accounts";
import { type FormStart, typed } from "../api/formStart";
import { ACCOUNT_TYPES, colorOf, freeColor, showsLeft, useAccounts } from "../lib/accounts";
import { rupees, today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { ColorStep } from "./ColorStep";
import { AddMoney } from "./AddMoney";
import { BankField } from "./BankField";
import { Choose } from "./Choose";
import { Form } from "./Form";
import { ImportStatement } from "./ImportStatement";
import { Segments } from "./Segments";
import { Button, Dialog, Field, Fold } from "./ui";
import { NumberInput } from "./NumberInput";

type Values = Record<"name" | "bank" | "last4" | "upi" | "balance" | "opened" | "low" | "limit" | "statement" | "due", string>;

const UPI = "[\\w.\\-]{2,60}@[A-Za-z0-9.]{2,30}";

const plain = (value: string | number | null | undefined) => (value === null || value === undefined ? "" : String(Number(value)));

const SHOWS = [
  { value: "OWED", label: "What I owe" },
  { value: "LEFT", label: "Credit I have left" },
] as const satisfies readonly { value: CardShows; label: string }[];

/** Turns what is owed into what is left of the limit, and the other way round. */
const otherSide = (amount: string | number, limit: string | number) =>
  amount === "" ? "" : String(Number((Number(limit) - Number(amount)).toFixed(2)));

/** Says in words what a typed amount means, because both ways of typing it look alike. */
function CardSum({ owed, limit }: { owed: string; limit: string }) {
  if (owed === "") return null;
  const sum = Number(owed);
  return (
    <p className="hint" role="status">
      {sum > 0
        ? "You owe this, so it counts as "
        : sum < 0
          ? "You paid more than you owed, so it counts as "
          : "You owe nothing, so it counts as "}
      <b>{rupees(sum && -sum)}</b>
      {Number(limit) > 0 && (
        <>
          , with <b>{rupees(Number(limit) - sum)}</b> of credit left
        </>
      )}
    </p>
  );
}

const startValues = (account?: Account): Values => ({
  name: account?.name ?? "",
  bank: account?.bank ?? "",
  last4: account?.last4 ?? "",
  upi: account?.upi_ids.join(", ") ?? "",
  balance: account?.card_shows === "LEFT" ? otherSide(account.opening_balance ?? "", account.credit_limit ?? 0) : plain(account?.opening_balance),
  opened: account?.opened_on ?? today(),
  low: plain(account?.low_balance),
  limit: plain(account?.credit_limit),
  statement: plain(account?.statement_day),
  due: plain(account?.due_day),
});

type Props = { existing?: Account; /** Said in the chat. */ start?: FormStart; onClose: () => void };

export function AccountForm({ existing, start, onClose }: Props) {
  const [type, setType] = useState<AccountType>(existing?.type ?? start?.account_type ?? "SAVINGS");
  const [values, setValues] = useState(() => {
    const saved = startValues(existing);
    const balance = existing ? saved.balance : (typed(start?.amount) ?? "");
    return { ...saved, name: start?.name ?? saved.name, bank: saved.bank || (start?.bank ?? ""), balance };
  });
  const others = useAccounts();
  const [picked, setPicked] = useState<string | null>(null);
  const color = picked ?? (existing ? colorOf(existing) : freeColor(others.data ?? []));
  const [added, setAdded] = useState<Account | null>(null);
  const isCard = type === "CREDIT_CARD";
  const isCash = type === "CASH";
  const [shows, setShows] = useState<CardShows>(existing?.card_shows ?? "OWED");
  const isLeft = isCard && shows === "LEFT";
  const opening = isLeft ? otherSide(values.balance, values.limit) : values.balance;
  const save = useSave<void, Account>(
    () =>
      accountsApi.save(existing?.id ?? null, {
        type,
        name: values.name,
        bank: values.bank || null,
        last4: values.last4 || null,
        color,
        upi_ids: values.upi.split(/[\s,]+/).filter(Boolean),
        opening_balance: opening || null,
        opened_on: opening ? values.opened : null,
        low_balance: values.low || null,
        credit_limit: values.limit || null,
        statement_day: Number(values.statement) || null,
        due_day: Number(values.due) || null,
        card_shows: isLeft ? "LEFT" : "OWED",
      }),
    (account) => (existing ? onClose() : setAdded(account)),
    existing ? "Account changed" : undefined, // the next window says that a new one is there
  );
  const types = ACCOUNT_TYPES.filter((item) => !existing || (existing.type === "CREDIT_CARD") === (item.value === "CREDIT_CARD"));

  type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { money?: boolean };
  const input = (name: keyof Values, label: string, hint?: string, { money, ...props }: InputProps = {}) => {
    const answer = {
      value: values[name],
      onChange: (event: { target: { value: string } }) => {
        const next = { ...values, [name]: event.target.value };
        // A new limit on a card that is there already leaves more to spend. It doesn't change what is owed.
        if (name === "limit" && isLeft && existing) next.balance = otherSide(opening, next.limit);
        setValues(next);
      },
    };
    return (
      <Field label={label} hint={hint}>
        {(field) =>
          money ? (
            <NumberInput {...field} money step="0.01" {...props} {...answer} />
          ) : (
            <input {...field} type="text" placeholder="Optional" maxLength={60} {...props} {...answer} />
          )
        }
      </Field>
    );
  };
  const day = { type: "number", inputMode: "numeric", min: 1, max: 31 } as const;

  const names = (
    <div className="field-row">
      <Field label="Type">{(field) => <Choose {...field} value={type} choices={types} onChange={setType} />}</Field>
      {input("name", "Name", "What you call it", { required: true, placeholder: isCard ? "e.g. Regalia" : "e.g. HDFC savings" })}
    </div>
  );
  const last4 = input("last4", "Last 4 digits, optional", "Tells two accounts at one bank apart", {
    placeholder: "e.g. 4321",
    inputMode: "numeric",
    pattern: "\\d{4}",
    maxLength: 4,
    title: "Invalid number. Enter exactly 4 digits.",
  });
  const balance = input(
    "balance",
    isLeft ? "Credit left (₹), optional" : isCard ? "Amount owed (₹), optional" : "Balance (₹), optional",
    "Leave it empty, and it follows your statements and transactions",
    {
      money: true,
      // More than the card allows can only be left after paying too much, and that is said below
      min: isCard && !isLeft && !(Number(existing?.opening_balance) < 0) ? "0" : undefined,
      placeholder: isLeft ? "e.g. 142000" : isCard ? "e.g. 8000" : "e.g. 25000",
    },
  );
  // Only an amount needs a day. Without one every transaction counts.
  const opened =
    values.balance !== "" &&
    input("opened", "Starting date", "The day of this amount. Earlier transactions don't change the balance", {
      type: "date",
      max: today(),
      required: true,
    });
  const cardAmounts = (
    <>
      <div className="field">
        <span className="field-label">Show this card by</span>
        <Segments
          label="Show this card by"
          options={SHOWS}
          value={shows}
          onChange={(next) => {
            setShows(next);
            if (Number(values.limit) > 0) setValues({ ...values, balance: otherSide(values.balance, values.limit) });
          }}
        />
      </div>
      <div className="field-row">
        {input("limit", isLeft ? "Credit limit (₹)" : "Credit limit (₹), optional", "You are warned before you go over it", {
          money: true,
          min: "0.01",
          required: isLeft,
          placeholder: "e.g. 150000",
        })}
        {balance}
      </div>
      {(!isLeft || Number(values.limit) > 0) && <CardSum owed={opening} limit={values.limit} />}
      {opened}
      <div className="field-row">
        {input("statement", "Statement day, optional", "Day of the month", { ...day, placeholder: "e.g. 18" })}
        {input("due", "Due day, optional", "Day of the month the bill is due", { ...day, placeholder: "e.g. 5" })}
      </div>
    </>
  );
  const upi = input("upi", "UPI IDs, optional", "Such as name@okhdfcbank. Separate several with commas", {
    placeholder: "e.g. name@okhdfcbank",
    maxLength: 500,
    pattern: `[\\s,]*${UPI}([\\s,]+${UPI})*[\\s,]*`,
    title: "Invalid UPI ID. Write it like name@okhdfcbank.",
  });
  const low = input("low", "Warn below (₹), optional", "You see a note when the balance is under this", {
    money: true,
    min: "0",
    placeholder: "e.g. 5000",
  });
  const colors = (
    <ColorStep
      color={color}
      onChange={setPicked}
      preview={{
        name: values.name,
        type,
        bank: isCash ? null : values.bank || null,
        last4: isCash ? null : values.last4 || null,
        balance: String((existing ? Number(existing.balance) : 0) || Number(opening) * (isCard ? -1 : 1)),
        credit_limit: isCard ? values.limit || null : null,
        card_shows: isLeft ? "LEFT" : "OWED",
      }}
    />
  );

  if (added) return <NextSteps account={added} onClose={onClose} />;
  return (
    <Dialog title={existing ? `Edit ${existing.name}` : "Add account"} onClose={onClose} steady form>
      <Form submit={existing ? "Save changes" : "Save account"} onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
        {names}
        {!isCash && <BankField isWallet={type === "WALLET"} value={values.bank} onChange={(bank) => setValues({ ...values, bank })} />}
        {!isCard && (
          <div className="field-row">
            {balance}
            {opened}
          </div>
        )}
        <Fold
          title="More details, optional"
          summary={
            isCard
              ? "Credit limit, amount owed, bill dates, last 4 digits, colour"
              : isCash
                ? "Low balance warning, colour"
                : "Last 4 digits, UPI IDs, low balance warning, colour"
          }
          open={!!existing}
        >
          {isCard && cardAmounts}
          {!isCash && (
            <div className="field-row">
              {last4}
              {upi}
            </div>
          )}
          {!isCard && low}
          {colors}
        </Fold>
      </Form>
    </Dialog>
  );
}

/** What fills a new account: its statement, or transactions by hand. */
function NextSteps({ account, onClose }: { account: Account; onClose: () => void }) {
  const { pathname } = useLocation();
  const [start] = useState(pathname);
  useEffect(() => {
    if (pathname !== start) onClose(); // a statement that was read opens its own page
  }, [pathname, start, onClose]);
  const isCash = account.type === "CASH";
  return (
    <Dialog title={`${account.name} is added`} onClose={onClose} narrow>
      <div className="stack">
        <p>
          {isCash
            ? "Add what you spend and receive in cash, and the balance follows."
            : account.type === "CREDIT_CARD"
              ? "Import a statement or add transactions yourself. What you owe on it follows from them, whatever their dates."
              : "Import a statement or add transactions yourself. The balance follows from them."}
        </p>
        <div className="actions">
          {!isCash && <ImportStatement accountId={account.id} primary />}
          <AddMoney accountId={account.id} onDone={onClose} />
          <Button kind="quiet" onClick={onClose}>
            Later
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** The user types what the bank shows, and the difference is added as a visible correction. */
export function BalanceForm({ account, onClose }: { account: Account; onClose: () => void }) {
  const isCard = account.type === "CREDIT_CARD";
  const [balance, setBalance] = useState("");
  const [shows, setShows] = useState<CardShows>(showsLeft(account) ? "LEFT" : "OWED");
  const limit = account.credit_limit ?? "";
  const isLeft = isCard && shows === "LEFT";
  const stated = isLeft ? otherSide(balance, limit) : balance;
  const save = useSave<void, Account>(() => accountsApi.correct(account.id, stated), onClose, "Balance corrected");
  return (
    <Dialog title={`Correct ${account.name}`} onClose={onClose} narrow>
      <Form submit="Correct balance" onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
        {isCard && limit && (
          <Segments
            label="What do you want to enter?"
            options={SHOWS}
            value={shows}
            onChange={(next) => {
              setShows(next);
              setBalance(otherSide(balance, limit));
            }}
          />
        )}
        <Field
          label={isLeft ? "Credit left today (₹)" : isCard ? "Amount owed today (₹)" : "Balance today (₹)"}
          hint="As your bank shows it. The difference is added as a correction that you can see and delete"
        >
          {(field) => (
            <NumberInput
              {...field}
              money
              placeholder="e.g. 25000"
              step="0.01"
              required
              value={balance}
              onChange={(event) => setBalance(event.target.value)}
            />
          )}
        </Field>
        {isCard && <CardSum owed={stated} limit={limit} />}
      </Form>
    </Dialog>
  );
}
