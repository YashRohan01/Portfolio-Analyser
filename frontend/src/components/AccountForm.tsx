import { useState } from "react";
import { type Account, type AccountType, accountsApi } from "../api/accounts";
import { ACCOUNT_TYPES, colorOf, freeColor, useAccounts } from "../lib/accounts";
import { today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { ColorStep } from "./ColorStep";
import { Form, type Step } from "./Form";
import { Dialog, Field } from "./ui";

type Values = Record<"name" | "bank" | "last4" | "upi" | "balance" | "opened" | "low" | "limit" | "statement" | "due", string>;

const UPI = "[\\w.\\-]{2,60}@[A-Za-z0-9.]{2,30}";

const plain = (value: string | number | null | undefined) => (value === null || value === undefined ? "" : String(Number(value)));

const startValues = (account?: Account): Values => ({
  name: account?.name ?? "",
  bank: account?.bank ?? "",
  last4: account?.last4 ?? "",
  upi: account?.upi_ids.join(", ") ?? "",
  balance: plain(account?.opening_balance),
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
  const save = useSave<void, Account>(
    () =>
      accountsApi.save(existing?.id ?? null, {
        type,
        name: values.name,
        bank: values.bank || null,
        last4: values.last4 || null,
        color,
        upi_ids: values.upi.split(/[\s,]+/).filter(Boolean),
        opening_balance: values.balance,
        opened_on: values.opened,
        low_balance: values.low || null,
        credit_limit: values.limit || null,
        statement_day: Number(values.statement) || null,
        due_day: Number(values.due) || null,
      }),
    onClose,
    existing ? "Account changed" : "Account added",
  );
  const types = ACCOUNT_TYPES.filter((item) => !existing || (existing.type === "CREDIT_CARD") === (item.value === "CREDIT_CARD"));

  const input = (name: keyof Values, label: string, hint?: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field label={label} hint={hint}>
      {(field) => (
        <input
          {...field}
          type="text"
          placeholder="Optional"
          maxLength={60}
          {...props}
          value={values[name]}
          onChange={(event) => setValues({ ...values, [name]: event.target.value })}
        />
      )}
    </Field>
  );
  const money = { type: "number", inputMode: "decimal", step: "0.01" } as const;
  const day = { type: "number", inputMode: "numeric", min: 1, max: 31 } as const;

  const names = (
    <>
      <div className="field-row">
        <Field label="Type">
          {(field) => (
            <select {...field} value={type} onChange={(event) => setType(event.target.value as AccountType)}>
              {types.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          )}
        </Field>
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
  const amounts = (
    <>
      <div className="field-row">
        {input(
          "balance",
          isCard ? "Amount owed (₹)" : "Balance (₹)",
          isCard ? "On the starting date. 0 if nothing" : "At the start of the starting date",
          {
            ...money,
            required: true,
            placeholder: isCard ? "e.g. 8000" : "e.g. 25000",
          },
        )}
        {input("opened", "Starting date", "Later transactions change the balance, earlier ones don't", {
          type: "date",
          max: today(),
          required: true,
        })}
      </div>
      {isCard
        ? input("limit", "Credit limit (₹), optional", "You are warned before you go over it", {
            ...money,
            min: "0.01",
            placeholder: "e.g. 150000",
          })
        : input("low", "Warn below (₹), optional", "You see a note when the balance is under this", {
            ...money,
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
          balance: String((existing ? Number(existing.balance) : 0) || Number(values.balance) * (isCard ? -1 : 1)),
        }}
      />
    ),
  };
  const steps: Step[] = isCard
    ? [
        { title: "Card and bank", content: names },
        { title: "Amount owed", content: amounts },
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
  const save = useSave<void, Account>(() => accountsApi.correct(account.id, balance), onClose, "Balance corrected");
  return (
    <Dialog title={`Correct ${account.name}`} onClose={onClose} narrow>
      <Form submit="Correct balance" onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
        <Field
          label={isCard ? "Amount owed today (₹)" : "Balance today (₹)"}
          hint="As your bank shows it. The difference is added as a correction that you can see and delete"
        >
          {(field) => (
            <input
              {...field}
              type="number"
              placeholder="e.g. 25000"
              inputMode="decimal"
              step="0.01"
              required
              value={balance}
              onChange={(event) => setBalance(event.target.value)}
            />
          )}
        </Field>
      </Form>
    </Dialog>
  );
}
