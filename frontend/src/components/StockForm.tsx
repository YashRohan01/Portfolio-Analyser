import { Form } from "./Form";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type StockTransaction, stocksApi } from "../api/stocks";
import { longDate, price, rupeesExact, today } from "../lib/format";
import { useSave } from "../lib/useSave";
import type { SipStart } from "./SipForm";
import { useAccountChoice } from "./AccountField";
import { Segments } from "./Segments";
import { type PickedStock, StockPicker } from "./StockPicker";
import { MakeSip, TRADES } from "./TransactionForm";
import { Button, Dialog, ErrorNote, Field } from "./ui";

type Props = {
  existing?: StockTransaction;
  stock?: PickedStock;
  onClose: () => void;
  top?: ReactNode;
  /** As in TransactionForm. */ onRecurring?: (start: SipStart) => void;
};

export function StockForm({ existing, stock: startStock, onClose, top, onRecurring }: Props) {
  const [stock, setStock] = useState<PickedStock | null>(existing ?? startStock ?? null);
  const [type, setType] = useState<"BUY" | "SELL">(existing?.txn_type ?? "BUY");
  const [date, setDate] = useState(existing?.trade_date ?? "");
  const [quantity, setQuantity] = useState(existing ? String(existing.quantity) : "");
  const [paid, setPaid] = useState(existing ? String(Number(existing.price)) : "");
  const [charges, setCharges] = useState(existing && Number(existing.charges) ? existing.charges : "");
  const account = useAccountChoice({ saved: existing?.account_id });

  const [recurring, setRecurring] = useState(false);
  const canRecur = !!onRecurring && !existing && type === "BUY";
  const toSip = canRecur && recurring;

  const quote = useQuery({
    queryKey: ["stock-quote", stock?.symbol, date],
    queryFn: () => stocksApi.quote(stock!.symbol, date),
    enabled: !!stock && !!date && date <= today(),
    retry: false,
  });
  const save = useSave(
    () =>
      stocksApi.save(existing?.id ?? null, {
        symbol: stock!.symbol,
        txn_type: type,
        trade_date: date,
        quantity: Number(quantity),
        price: paid,
        charges: charges || "0",
        account_id: account.id,
      }),
    onClose,
    existing ? "Transaction changed" : "Transaction added",
  );
  const total = Number(quantity) * Number(paid) + (type === "BUY" ? 1 : -1) * Number(charges);

  return (
    <Dialog title={existing ? "Edit transaction" : "Add transaction"} onClose={onClose} steady>
      <Form
        submit={toSip ? "Continue to SIP" : "Save transaction"}
        onSubmit={() => {
          if (!toSip) return save.mutate(undefined);
          const amount = (Number(quantity) * Number(paid)).toFixed(2);
          onRecurring({ stock: stock!, amount, date, nav: paid, units: quantity, account_id: account.id });
        }}
        busy={save.isPending}
        blocked={total <= 0 && !!Number(quantity) && !!Number(paid) && "The charges are higher than the sale itself"}
        error={save.error}
      >
        {top}
        <Segments label="Type" options={TRADES} value={type} onChange={setType} />
        <StockPicker value={stock} onChange={setStock} />
        <div className="field-row">
          <Field label="Date">
            {(field) => (
              <input {...field} type="date" required max={today()} value={date} onChange={(event) => setDate(event.target.value)} />
            )}
          </Field>
          <Field label="Shares" hint="As on that day, before any later split">
            {(field) => (
              <input
                {...field}
                placeholder="e.g. 10"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                required
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            )}
          </Field>
        </div>
        <div className="field-row">
          <Field
            label="Price per share (₹)"
            hint={
              quote.data &&
              `Closed at ${price(quote.data.price)}${quote.data.price_date === date ? "" : ` on ${longDate(quote.data.price_date)}`}`
            }
          >
            {(field) => (
              <input
                {...field}
                placeholder="e.g. 1450.50"
                type="number"
                inputMode="decimal"
                min="0.0001"
                step="0.0001"
                required
                value={paid}
                onChange={(event) => setPaid(event.target.value)}
              />
            )}
          </Field>
          <Field label="Charges (₹, optional)" hint="Brokerage, taxes and fees">
            {(field) => (
              <input
                {...field}
                placeholder="e.g. 20"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={charges}
                onChange={(event) => setCharges(event.target.value)}
              />
            )}
          </Field>
        </div>
        {quote.data && !paid && (
          <div>
            <Button onClick={() => setPaid(String(Number(quote.data.price)))}>Use the closing price</Button>
          </div>
        )}
        <ErrorNote error={quote.error} />
        {account.field(type === "BUY" ? "Paid from" : "Paid into", { date })}
        {total > 0 && (
          <p aria-live="polite">
            {type === "BUY" ? "You paid" : "You received"} <strong>{rupeesExact(total)}</strong>
          </p>
        )}
        {canRecur && <MakeSip checked={recurring} onChange={setRecurring} />}
      </Form>
    </Dialog>
  );
}
