import { useState } from "react";
import { type Account, type AccountType, accountsApi, type CardShows } from "../api/accounts";
import { ACCOUNT_TYPES, colorOf, freeColor, showsLeft, useAccounts } from "../lib/accounts";
import { rupees, today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { ColorStep } from "./ColorStep";
import { Form, type Step } from "./Form";
import { Choose } from "./Choose";
import { Segments } from "./Segments";
import { Dialog, Field } from "./ui";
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
  balance: account?.card_shows === "LEFT" ? otherSide(account.opening_balance, account.credit_limit ?? 0) : plain(account?.opening_balance),
  opened: account?.opened_on ?? today(),
  low: plain(account?.low_balance),
  limit: plain(account?.credit_limit),
  statement: plain(account?.statement_day),
  due: plain(account?.due_day),
});

export function AccountForm({ existing, onClose }: { existing?: Account; onClose: () => void }) {
  const [type, setType] = useState<AccountType>(existing?.type ?? "SAVINGS");
  const [values, setValues] = useState(() => startValues(existing));
  const others = useAccounts();
  const [picked, setPicked] = useState<string | null>(null);
  const color = picked ?? (existing ? colorOf(existing) : freeColor(others.data ?? []));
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
        opening_balance: opening,
        opened_on: values.opened,
        low_balance: values.low || null,
        credit_limit: values.limit || null,
        statement_day: Number(values.statement) || null,
        due_day: Number(values.due) || null,
        card_shows: isLeft ? "LEFT" : "OWED",
      }),
    onClose,
    existing ? "Account changed" : "Account added",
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
    <>
      <div className="field-row">
        <Field label="Type">{(field) => <Choose {...field} value={type} choices={types} onChange={setType} />}</Field>
        {input("name", "Name", "What you call it, such as HDFC", { required: true, placeholder: "e.g. HDFC savings" })}
      </div>
      {!isCash && (
        <div className="field-row">
          {input("bank", type === "WALLET" ? "App, optional" : "Bank, optional", undefined, {
            placeholder: type === "WALLET" ? "e.g. Paytm" : "e.g. HDFC Bank",
          })}
          {input("last4", "Last 4 digits, optional", "Tells two accounts at one bank apart", {
            placeholder: "e.g. 4321",
            inputMode: "numeric",
            pattern: "\\d{4}",
            maxLength: 4,
            title: "Invalid number. Enter exactly 4 digits.",
          })}
        </div>
      )}
    </>
  );
  const balance = input(
    "balance",
    isLeft ? "Credit left (₹)" : isCard ? "Amount owed (₹)" : "Balance (₹)",
    isCard ? `On the starting date${isLeft ? "" : ". 0 if nothing"}` : "At the start of the starting date",
    {
      money: true,
      required: true,
      // More than the card allows can only be left after paying too much, and that is said below
      min: isCard && !isLeft && !(Number(existing?.opening_balance) < 0) ? "0" : undefined,
      placeholder: isLeft ? "e.g. 142000" : isCard ? "e.g. 8000" : "e.g. 25000",
    },
  );
  const opened = input("opened", "Starting date", "Later transactions change the balance, earlier ones don't", {
    type: "date",
    max: today(),
    required: true,
  });
  const amounts = isCard ? (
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
    </>
  ) : (
    <>
      <div className="field-row">
        {balance}
        {opened}
      </div>
      {input("low", "Warn below (₹), optional", "You see a note when the balance is under this", {
        money: true,
        min: "0",
        placeholder: "e.g. 5000",
      })}
    </>
  );
  const upi = input("upi", "UPI IDs, optional", "Such as name@okhdfcbank. Separate several with commas", {
    placeholder: "e.g. name@okhdfcbank",
    maxLength: 500,
    pattern: `[\\s,]*${UPI}([\\s,]+${UPI})*[\\s,]*`,
    title: "Invalid UPI ID. Write it like name@okhdfcbank.",
  });
  const bill = (
    <>
      <div className="field-row">
        {input("statement", "Statement day, optional", "Day of the month", { ...day, placeholder: "e.g. 18" })}
        {input("due", "Due day, optional", "Day of the month the bill is due", { ...day, placeholder: "e.g. 5" })}
      </div>
      {upi}
    </>
  );
  const colors = {
    title: "Colour",
    content: (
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
    ),
  };
  const steps: Step[] = isCard
    ? [
        { title: "Card and bank", content: names },
        { title: "Limit and balance", content: amounts },
        { title: "Bill dates", content: bill },
        colors,
      ]
    : isCash
      ? [
          {
            title: "Name and balance",
            content: (
              <>
                {names}
                {amounts}
              </>
            ),
          },
          colors,
        ]
      : [
          {
            title: "Type and bank",
            content: (
              <>
                {names}
                {upi}
              </>
            ),
          },
          { title: "Balance", content: amounts },
          colors,
        ];

  return (
    <Dialog title={existing ? `Edit ${existing.name}` : "Add account"} onClose={onClose} steady form>
      <Form
        submit={existing ? "Save changes" : "Save account"}
        onSubmit={() => save.mutate()}
        busy={save.isPending}
        error={save.error}
        steps={steps}
        saved={!!existing}
      />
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
