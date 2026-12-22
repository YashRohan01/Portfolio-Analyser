import { Form } from "./Form";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type Transaction, transactionsApi } from "../api/transactions";
import { longDate, price, today, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { FundPicker, type PickedFund } from "./FundPicker";
import { Segments } from "./Segments";
import type { SipStart } from "./SipForm";
import { Dialog, ErrorNote, Field, Fold } from "./ui";

export const TRADES = [
  { value: "BUY", label: "Bought" },
  { value: "SELL", label: "Sold" },
] as const;

type Props = {
  existing?: Transaction;
  fund?: PickedFund;
  onClose: () => void;
  top?: ReactNode;
  /** Offers to turn the purchase into a SIP, which is then set up from what was filled in here. */
  onRecurring?: (start: SipStart) => void;
};

export function TransactionForm({ existing, fund: startFund, onClose, top, onRecurring }: Props) {
  const [fund, setFund] = useState<PickedFund | null>(existing ?? startFund ?? null);
  const [type, setType] = useState<"BUY" | "SELL">(existing?.txn_type ?? "BUY");
  const [date, setDate] = useState(existing?.txn_date ?? "");
  const [amount, setAmount] = useState(existing?.amount ?? "");
  const [unitCount, setUnitCount] = useState(existing ? String(Number(existing.units)) : "");
  const [ownNav, setOwnNav] = useState(existing?.nav_is_custom ? String(Number(existing.nav)) : "");
  const [recurring, setRecurring] = useState(false);
  const account = useAccountChoice({ saved: existing?.account_id });
  // Figures that came with the entry are dropped when what they were worked out from changes.
  const [typed, setTyped] = useState({ amount: !existing, units: !existing });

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
        nav: ownNav || null,
        account_id: account.id,
      }),
    onClose,
    existing ? "Transaction changed" : "Transaction added",
  );

  /** A purchase keeps its amount and a sale keeps its units. The other figure is worked out again. */
  const priceChanged = () => {
    if (type === "SELL" && unitCount && !typed.amount) setAmount("");
    else if (!typed.units) setUnitCount("");
  };
  const nav = Number(ownNav) || Number(quote.data?.nav) || 0;
  const estimate = nav && amount && !unitCount ? Number(amount) / nav : null;
  const canRecur = !!onRecurring && !existing && type === "BUY";
  const toSip = canRecur && recurring;

  const unitsField = (
    <Field
      label={type === "BUY" ? "Units, optional" : "Units"}
      hint={type === "BUY" ? "As your statement shows them" : "Enter the amount, the units or both"}
    >
      {(field) => (
        <input
          {...field}
          placeholder="e.g. 42.318"
          type="number"
          inputMode="decimal"
          min="0.000001"
          step="0.000001"
          value={unitCount}
          onChange={(e) => {
            setUnitCount(e.target.value);
            setTyped({ ...typed, units: true });
            if (type === "SELL" && !typed.amount) setAmount("");
          }}
        />
      )}
    </Field>
  );

  return (
    <Dialog title={existing ? "Edit transaction" : "Add transaction"} onClose={onClose} steady>
      <Form
        submit={toSip ? "Continue to SIP" : existing ? "Save changes" : "Save transaction"}
        onSubmit={() => {
          if (toSip) onRecurring({ fund: fund!, amount, date, nav: ownNav || null, units: unitCount || null, account_id: account.id });
          else save.mutate(undefined);
        }}
        busy={save.isPending}
        blocked={!amount && !unitCount && "Still needed: the amount or the units"}
        error={save.error}
      >
        {top}
        <Segments label="Type" options={TRADES} value={type} onChange={setType} />
        <FundPicker
          value={fund}
          onChange={(next) => {
            setFund(next);
            priceChanged();
          }}
        />
        <div className="field-row">
          <Field
            label="Date"
            hint={
              quote.data
                ? `NAV ${price(quote.data.nav)}${quote.data.nav_date === date ? "" : ` from ${longDate(quote.data.nav_date)}, the next working day`}`
                : "The NAV of this day is looked up"
            }
          >
            {(field) => (
              <input
                {...field}
                type="date"
                required
                max={today()}
                value={date}
                onChange={(e) => {
                  setDate(e.target.value);
                  priceChanged();
                }}
              />
            )}
          </Field>
          <Field label="Amount (₹)" hint={estimate ? `About ${units(estimate)} units` : undefined}>
            {(field) => (
              <input
                {...field}
                placeholder="e.g. 5000"
                type="number"
                inputMode="decimal"
                min="0.01"
                step="0.01"
                required={type === "BUY"}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setTyped({ ...typed, amount: true });
                  if (!typed.units) setUnitCount("");
                }}
              />
            )}
          </Field>
        </div>
        {account.field(type === "BUY" ? "Paid from" : "Paid into", { date })}
        {!ownNav && <ErrorNote error={quote.error} />}
        {type === "SELL" && unitsField}
        <Fold title={type === "SELL" ? "Use your own price" : "Match your statement exactly"} open={!!ownNav} summary="Optional">
          <div className="field-row">
            <Field
              label="Price per unit (₹), optional"
              hint={ownNav ? "Your own price. Empty it to use the NAV" : "Type a price to use your own"}
            >
              {(field) => (
                <input
                  {...field}
                  type="number"
                  inputMode="decimal"
                  min="0.000001"
                  step="0.000001"
                  placeholder={quote.data ? String(Number(quote.data.nav)) : "NAV of that day"}
                  value={ownNav}
                  onChange={(e) => {
                    setOwnNav(e.target.value);
                    priceChanged();
                  }}
                />
              )}
            </Field>
            {type === "BUY" && unitsField}
          </div>
        </Fold>
        {canRecur && <MakeSip checked={recurring} onChange={setRecurring} />}
      </Form>
    </Dialog>
  );
}

export function MakeSip({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>
        Make this a recurring SIP
        <span className="sub">This becomes its first purchase. You choose how often on the next screen</span>
      </span>
    </label>
  );
}
