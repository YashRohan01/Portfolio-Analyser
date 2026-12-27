import { Form } from "./Form";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type StockQuote, type StockTransaction, stocksApi } from "../api/stocks";
import { longDate, price, rupeesExact, today } from "../lib/format";
import { clockText, type PriceTime } from "../lib/priceTime";
import { useSave } from "../lib/useSave";
import type { SipStart } from "./SipForm";
import { useAccountChoice } from "./AccountField";
import { OwnedPicker } from "./OwnedPicker";
import { Segments } from "./Segments";
import { type PickedStock, StockPicker } from "./StockPicker";
import { PriceTimeFields } from "./PriceTimeFields";
import { MakeSip } from "./MakeSip";
import { TRADES } from "./TransactionForm";
import { Button, Dialog, ErrorNote, Field } from "./ui";
import { NumberInput } from "./NumberInput";

type Props = {
  existing?: StockTransaction;
  stock?: PickedStock;
  onClose: () => void;
  top?: ReactNode;
  /** As in TransactionForm. */ draft?: SipStart | null;
  onRecurring?: (start: SipStart) => void;
};

/** "Opened at 100.50", and what it is if there was no price at that time or on that day. */
function quoteText({ price: value, price_at, price_date }: StockQuote, time: PriceTime, date: string): string {
  const what = { OPEN: "Opened at", CLOSE: "Closed at", CUSTOM: `At ${clockText(time.price_time ?? "")} it was` }[price_at];
  const day = price_date === date ? "" : ` on ${longDate(price_date)}`;
  return `${what} ${price(value)}${day}${price_at === time.price_at ? "" : `. There is no ${time.price_at === "OPEN" ? "opening" : clockText(time.price_time!)} price for this day.`}`;
}

export function StockForm({ existing, stock: startStock, onClose, top, draft, onRecurring }: Props) {
  const [stock, setStock] = useState<PickedStock | null>(existing ?? draft?.stock ?? startStock ?? null);
  const [type, setType] = useState<"BUY" | "SELL">(existing?.txn_type ?? "BUY");
  const [date, setDate] = useState(existing?.trade_date ?? draft?.date ?? "");
  const [quantity, setQuantity] = useState(existing ? String(existing.quantity) : (draft?.units ?? ""));
  // A saved price stays as it is until another time is picked
  const [time, setTime] = useState<PriceTime>(
    existing ? { price_at: "CUSTOM", price_time: null } : (draft?.time ?? { price_at: "OPEN", price_time: null }),
  );
  /** Typed by the user. Without it, the price of that time is filled in. */
  const [own, setOwn] = useState<string | null>(existing ? String(Number(existing.price)) : (draft?.nav ?? null));
  const [charges, setCharges] = useState(existing && Number(existing.charges) ? existing.charges : (draft?.charges ?? ""));
  const account = useAccountChoice({ saved: existing?.account_id, start: draft?.account_id ?? undefined });

  const isKnown = time.price_at !== "CUSTOM" || !!time.price_time;
  const quote = useQuery({
    queryKey: ["stock-quote", stock?.symbol, date, time],
    queryFn: () => stocksApi.quote(stock!.symbol, date, time),
    enabled: !!stock && !!date && date <= today() && isKnown,
    retry: false,
  });
  // The price of another day is offered, but never filled in
  const found = quote.data && String(Number(Number(quote.data.price).toFixed(4)));
  const paid = own ?? (quote.data?.price_date === date ? found! : "");
  const pickTime = (next: PriceTime) => {
    const isEmptyTime = next.price_at === "CUSTOM" && !next.price_time;
    setOwn(isEmptyTime ? paid || null : null);
    setTime(next);
  };
  const typePrice = (value: string) => {
    setOwn(value);
    if (time.price_at !== "CUSTOM") setTime({ price_at: "CUSTOM", price_time: null });
  };

  const toSip = () => {
    const cost = Number(quantity) * Number(paid);
    const amount = cost ? cost.toFixed(2) : "";
    onRecurring!({ stock, amount, date, nav: own || null, units: quantity || null, account_id: account.id, charges, time });
  };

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
        submit="Save transaction"
        onSubmit={() => save.mutate(undefined)}
        busy={save.isPending}
        blocked={total <= 0 && !!Number(quantity) && !!Number(paid) && "The charges are higher than the sale itself"}
        error={save.error}
      >
        {top}
        <Segments label="Type" options={TRADES} value={type} onChange={setType} />
        {onRecurring && !existing && type === "BUY" && <MakeSip checked={false} onChange={toSip} />}
        {type === "BUY" ? (
          <StockPicker value={stock} onChange={setStock} />
        ) : (
          <OwnedPicker
            kind="stock"
            value={stock && { ref: stock.symbol, name: stock.name }}
            onChange={(owned) => setStock(owned && { symbol: owned.ref, name: owned.name })}
            saved={existing?.txn_type === "SELL" ? existing.symbol : undefined}
          />
        )}
        <div className="field-row">
          <Field label="Date">
            {(field) => (
              <input {...field} type="date" required max={today()} value={date} onChange={(event) => setDate(event.target.value)} />
            )}
          </Field>
          <Field label="Shares" hint="As on that day, before any later split">
            {(field) => (
              <NumberInput
                {...field}
                placeholder="e.g. 10"
                min="1"
                step="1"
                required
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            )}
          </Field>
        </div>
        <PriceTimeFields value={time} onChange={pickTime} isTimeOptional />
        <div className="field-row">
          <Field label="Price per share (₹)" hint={quote.data && quoteText(quote.data, time, date)}>
            {(field) => (
              <NumberInput
                {...field}
                money
                placeholder="e.g. 1450.50"
                min="0.0001"
                step="0.0001"
                required
                value={paid}
                onChange={(event) => typePrice(event.target.value)}
              />
            )}
          </Field>
          <Field label="Charges (₹), optional" hint="Brokerage, taxes and fees">
            {(field) => (
              <NumberInput
                {...field}
                money
                placeholder="e.g. 20"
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
            <Button onClick={() => setOwn(found!)}>Use {price(quote.data.price)}</Button>
          </div>
        )}
        <ErrorNote error={quote.error} />
        {account.field(type === "BUY" ? "Paid from" : "Paid into", { date })}
        {total > 0 && (
          <p aria-live="polite">
            {type === "BUY" ? "You paid" : "You received"} <strong>{rupeesExact(total)}</strong>
          </p>
        )}
      </Form>
    </Dialog>
  );
}
