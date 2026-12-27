import { useMutation } from "@tanstack/react-query";
import { CircleCheck, CircleX, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { stocksApi } from "../api/stocks";
import { longDate, price as money, today } from "../lib/format";
import { clockText } from "../lib/priceTime";
import { Form } from "./Form";
import { Button, Dialog, Field } from "./ui";
import { NumberInput } from "./NumberInput";

const FEWEST = 3;
const MOST = 5;

type Props = {
  stock: { symbol: string; name?: string | null };
  onFound: (time: string) => void;
  /** No time fits, or the user gave up looking for one. */
  onManual: () => void;
  onClose: () => void;
};

/** Works out when somebody's orders run from what they paid on a few days. */
export function FindOrderTime({ stock, onFound, onManual, onClose }: Props) {
  const [orders, setOrders] = useState(() => Array.from({ length: FEWEST }, () => ({ on: "", price: "" })));
  const [chosen, setChosen] = useState(0);
  const find = useMutation({ mutationFn: () => stocksApi.orderTime(stock.symbol, orders), onSuccess: () => setChosen(0) });
  const set = (index: number, part: Partial<(typeof orders)[number]>) => {
    find.reset(); // the answer was about other orders
    setOrders(orders.map((order, place) => (place === index ? { ...order, ...part } : order)));
  };
  const found = find.data;
  const times = found?.times ?? [];
  // On a phone the answer would be out of sight, under all the days
  const answer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (found) answer.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [found]);
  const isRepeated = (on: string) => !!on && orders.filter((order) => order.on === on).length > 1;

  return (
    <Dialog title="Find your order time" onClose={onClose}>
      <Form
        submit={!found ? "Find the time" : times.length ? `Use ${clockText(times[chosen].time)}` : "Set it up manually"}
        busyText="Comparing prices…"
        busy={find.isPending}
        error={find.error}
        onSubmit={() => {
          if (!found) return find.mutate();
          if (times.length) onFound(times[chosen].time.slice(0, 5));
          else onManual();
          onClose();
        }}
      >
        <p>
          Enter what you paid for one unit of {stock.name ?? stock.symbol} on {FEWEST} to {MOST} days. Your broker's order history has it.
        </p>
        {orders.map((order, index) => (
          <div className="field-row" key={index}>
            <Field label={`Day ${index + 1}`}>
              {(field) => (
                <input
                  {...field}
                  type="date"
                  required
                  max={today()}
                  data-problem={isRepeated(order.on) ? "This day is already in the list. Pick another one." : undefined}
                  value={order.on}
                  onChange={(event) => set(index, { on: event.target.value })}
                />
              )}
            </Field>
            <Field label={`Price paid on day ${index + 1} (₹)`}>
              {(field) => (
                <NumberInput
                  {...field}
                  money
                  placeholder="e.g. 289.65"
                  required
                  min="0.0001"
                  step="0.0001"
                  value={order.price}
                  onChange={(event) => set(index, { price: event.target.value })}
                />
              )}
            </Field>
          </div>
        ))}
        {orders.length < MOST && !found && (
          <div>
            <Button onClick={() => setOrders([...orders, { on: "", price: "" }])}>
              <Plus size={16} aria-hidden /> Add a day
            </Button>
          </div>
        )}
        {!found && <p className="hint">Days in the last two months give the most exact time. More days help too.</p>}
        <div role="status" ref={answer}>
          {found && times.length === 1 && (
            <p>
              <strong>Your orders run at about {clockText(times[0].time)}.</strong> All of them fit between {clockText(times[0].since)} and{" "}
              {clockText(times[0].until)}.
            </p>
          )}
          {found && !times.length && (
            <p className="notice">
              <strong>No time matches.</strong> These orders didn't run at one time of the day, so the SIP can't be set up automatically.
              Set it up manually by typing the price of each purchase.
            </p>
          )}
        </div>
        {times.length > 1 && (
          <fieldset>
            <legend>More than one time fits. The best is first.</legend>
            {times.map((item, index) => (
              <label className="choice" key={item.time}>
                <input type="radio" name="order-time" checked={chosen === index} onChange={() => setChosen(index)} />
                About {clockText(item.time)}, between {clockText(item.since)} and {clockText(item.until)}
              </label>
            ))}
          </fieldset>
        )}
        {found && !times.length && (
          <ul className="order-checks">
            {found.orders.map((item) => (
              <li key={item.on}>
                {item.was_reached ? <CircleCheck size={16} aria-hidden /> : <CircleX size={16} aria-hidden />}
                <span>
                  {longDate(item.on)}: {money(item.price)} {item.was_reached ? "is within" : "is outside"} that day's prices,{" "}
                  {money(item.low)} to {money(item.high)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Form>
    </Dialog>
  );
}
