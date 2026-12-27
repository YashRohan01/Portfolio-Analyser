import { Form } from "./Form";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type Transaction, transactionsApi } from "../api/transactions";
import { longDate, price, rupeesExact, today, units } from "../lib/format";
import { investedOf } from "../lib/stampDuty";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { FundPicker, type PickedFund } from "./FundPicker";
import { MakeSip } from "./MakeSip";
import { OwnedPicker } from "./OwnedPicker";
import { Segments } from "./Segments";
import type { SipStart } from "./SipForm";
import { Dialog, ErrorNote, Field, Fold } from "./ui";
import { NumberInput } from "./NumberInput";

export const TRADES = [
  { value: "BUY", label: "Bought" },
  { value: "SELL", label: "Sold" },
] as const;

type Props = {
  existing?: Transaction;
  fund?: PickedFund;
  onClose: () => void;
  top?: ReactNode;
  /** What was filled in before the user went to the SIP form and came back. */
  draft?: SipStart | null;
  /** Offers to make it a SIP. The SIP form then goes on from what is filled in here, however little that is. */
  onRecurring?: (start: SipStart) => void;
};

export function TransactionForm({ existing, fund: startFund, onClose, top, draft, onRecurring }: Props) {
  const [fund, setFund] = useState<PickedFund | null>(existing ?? draft?.fund ?? startFund ?? null);
  const [type, setType] = useState<"BUY" | "SELL">(existing?.txn_type ?? "BUY");
  const [date, setDate] = useState(existing?.txn_date ?? draft?.date ?? "");
  const [amount, setAmount] = useState(existing?.amount ?? draft?.amount ?? "");
  const [unitCount, setUnitCount] = useState(existing ? String(Number(existing.units)) : (draft?.units ?? ""));
  const [invested, setInvested] = useState(existing?.txn_type === "BUY" ? String(Number(existing.invested)) : (draft?.invested ?? ""));
  const [ownNav, setOwnNav] = useState(existing?.nav_is_custom ? String(Number(existing.nav)) : (draft?.nav ?? ""));
  const account = useAccountChoice({ saved: existing?.account_id, start: draft?.account_id ?? undefined });
  // Figures that came with the entry are dropped when what they were worked out from changes.
  const [typed, setTyped] = useState({
    amount: !existing,
    units: !existing,
    invested: !existing,
  });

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
        invested: (type === "BUY" && invested) || null,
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
  const pickFund = (next: PickedFund | null) => {
    setFund(next);
    priceChanged();
  };
  /** The day also decides whether there is stamp duty. */
  const dayChanged = () => {
    if (!typed.invested) setInvested("");
    priceChanged();
  };
  const nav = Number(ownNav) || Number(quote.data?.nav) || 0;
  const workedOut = type === "BUY" && amount && date ? investedOf(Number(amount), quote.data?.nav_date ?? date) : Number(amount);
  const buying = (type === "BUY" && Number(invested)) || workedOut;
  const estimate = nav && amount && !unitCount ? buying / nav : null;
  const duty = amount ? Number(amount) - buying : 0;
  const amountHint = [
    duty >= 0.005 && `${rupeesExact(buying)} invested after ${rupeesExact(duty)} stamp duty`,
    estimate && `${duty >= 0.005 ? "about" : "About"} ${units(estimate)} units`,
  ].filter(Boolean);
  const toSip = () =>
    onRecurring!({
      fund,
      amount,
      date,
      nav: ownNav || null,
      invested: invested || undefined,
      units: unitCount || null,
      account_id: account.id,
    });

  // A sale needs one of the two, so both have a star until one is there
  const needsEither = type === "SELL" && !amount && !unitCount;

  const unitsField = (
    <Field
      label={type === "BUY" ? "Units, optional" : "Units"}
      hint={type === "BUY" ? "As your statement shows them" : "Enter the amount, the units or both"}
    >
      {(field) => (
        <NumberInput
          {...field}
          placeholder="e.g. 42.318"
          min="0.000001"
          step="0.000001"
          aria-required={needsEither || undefined}
          data-problem={needsEither ? "Enter the amount, the units or both." : undefined}
          data-title="Amount or units"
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
        submit={existing ? "Save changes" : "Save transaction"}
        onSubmit={() => save.mutate(undefined)}
        busy={save.isPending}
        error={save.error}
      >
        {top}
        <Segments label="Type" options={TRADES} value={type} onChange={setType} />
        {onRecurring && !existing && type === "BUY" && <MakeSip checked={false} onChange={toSip} />}
        {type === "BUY" ? (
          <FundPicker value={fund} onChange={pickFund} />
        ) : (
          <OwnedPicker
            kind="fund"
            value={fund && { ref: String(fund.scheme_code), name: fund.scheme_name ?? "" }}
            onChange={(owned) => pickFund(owned && { scheme_code: Number(owned.ref), scheme_name: owned.name })}
            saved={existing?.txn_type === "SELL" ? String(existing.scheme_code) : undefined}
          />
        )}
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
                  dayChanged();
                }}
              />
            )}
          </Field>
          <Field label="Amount (₹)" hint={amountHint.join(", ") || undefined}>
            {(field) => (
              <NumberInput
                {...field}
                money
                placeholder="e.g. 5000"
                min="0.01"
                step="0.01"
                required={type === "BUY"}
                aria-required={needsEither || undefined}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setTyped({ ...typed, amount: true });
                  if (!typed.units) setUnitCount("");
                  if (!typed.invested) setInvested("");
                }}
              />
            )}
          </Field>
        </div>
        {account.field(type === "BUY" ? "Paid from" : "Paid into", { date })}
        {!ownNav && <ErrorNote error={quote.error} />}
        {type === "SELL" && unitsField}
        <Fold title={type === "SELL" ? "Use your own price" : "Match your statement exactly"} open={!!ownNav} summary="Optional">
          {type === "BUY" && (
            <Field label="Invested after stamp duty (₹), optional" hint="Leave it empty to take out 0.005%">
              {(field) => (
                <NumberInput
                  {...field}
                  money
                  min="0.01"
                  max={amount || undefined}
                  step="0.01"
                  placeholder={workedOut ? String(workedOut) : "Worked out"}
                  value={invested}
                  onChange={(e) => {
                    setInvested(e.target.value);
                    setTyped({ ...typed, invested: true });
                    if (!typed.units) setUnitCount("");
                  }}
                />
              )}
            </Field>
          )}
          <div className="field-row">
            <Field
              label="Price per unit (₹), optional"
              hint={ownNav ? "Your own price. Empty it to use the NAV" : "Type a price to use your own"}
            >
              {(field) => (
                <NumberInput
                  {...field}
                  money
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
      </Form>
    </Dialog>
  );
}
