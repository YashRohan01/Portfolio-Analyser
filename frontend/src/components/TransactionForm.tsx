import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type Transaction, transactionsApi } from "../api/transactions";
import { longDate, price, today, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { FundPicker, type PickedFund } from "./FundPicker";
import { Button, Dialog, ErrorNote, Field } from "./ui";

type Props = { existing?: Transaction; fund?: PickedFund; onClose: () => void; top?: ReactNode };

export function TransactionForm({ existing, fund: startFund, onClose, top }: Props) {
  const [fund, setFund] = useState<PickedFund | null>(existing ?? startFund ?? null);
  const [type, setType] = useState<"BUY" | "SELL">(existing?.txn_type ?? "BUY");
  const [date, setDate] = useState(existing?.txn_date ?? "");
  const [amount, setAmount] = useState(existing?.amount ?? "");
  const [unitCount, setUnitCount] = useState(existing?.units ?? "");

  const quote = useQuery({
    queryKey: ["nav", fund?.scheme_code, date],
    queryFn: () => transactionsApi.nav(fund!.scheme_code, date),
    enabled: !!fund && !!date && date <= today(),
    retry: false,
  });
  const save = useSave(
    () =>
      transactionsApi.save(existing?.id ?? null, {
        scheme_code: fund!.scheme_code,
        txn_type: type,
        txn_date: date,
        amount: amount || null,
        units: unitCount || null,
      }),
    onClose,
  );
  const ready = fund && date && (amount || (type === "SELL" && unitCount));
  const estimate = quote.data && amount && !unitCount ? Number(amount) / Number(quote.data.nav) : null;

  return (
    <Dialog title={existing ? "Edit transaction" : "Add transaction"} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(undefined);
        }}
      >
        {top}
        <div className="segments" role="group" aria-label="Type">
          <button type="button" aria-pressed={type === "BUY"} onClick={() => setType("BUY")}>
            Bought
          </button>
          <button type="button" aria-pressed={type === "SELL"} onClick={() => setType("SELL")}>
            Sold
          </button>
        </div>
        <FundPicker value={fund} onChange={setFund} />
        <Field
          label="Date"
          hint={
            quote.data &&
            `NAV ${price(quote.data.nav)}${quote.data.nav_date === date ? "" : ` from ${longDate(quote.data.nav_date)}, the next working day`}`
          }
        >
          {(field) => <input {...field} type="date" required max={today()} value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <ErrorNote error={quote.error} />
        <div className="field-row">
          <Field label="Amount (₹)" hint={estimate ? `About ${units(estimate)} units` : undefined}>
            {(field) => (
              <input
                {...field}
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                required={type === "BUY"}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            )}
          </Field>
          <Field
            label={type === "BUY" ? "Units (optional)" : "Units"}
            hint={type === "BUY" ? "Fill in to match your statement exactly" : "Enter the amount, the units or both"}
          >
            {(field) => (
              <input
                {...field}
                type="number"
                inputMode="decimal"
                min="0.000001"
                step="0.000001"
                value={unitCount}
                onChange={(e) => setUnitCount(e.target.value)}
              />
            )}
          </Field>
        </div>
        <ErrorNote error={save.error} />
        <Button type="submit" kind="primary" disabled={!ready || save.isPending}>
          Save transaction
        </Button>
      </form>
    </Dialog>
  );
}
