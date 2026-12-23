import { useMutation, useQuery } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import type { SipPlan } from "../api/sips";
import { type OrderTime, stocksApi } from "../api/stocks";
import { longDate, rupeesExact } from "../lib/format";
import { clockText } from "../lib/priceTime";
import type { SipEdits } from "./SipDates";
import { Button, ErrorNote } from "./ui";

const FEWEST = 3;
const MOST = 100;

type Props = {
  plan: SipPlan & { symbol: string };
  edits: SipEdits;
  onTime: (time: string) => Promise<void>;
};

/** One order for each day with a typed price. After a holiday, the price is of the day it was bought. */
export function typedOrders({ changed, added }: SipEdits): { on: string; price: string }[] {
  const byDay = new Map<string, string>();
  for (const row of [...Object.values(changed).map((item) => item.row), ...added])
    if (row.selected && row.own_nav) byDay.set(row.nav_date ?? row.date, row.own_nav);
  return [...byDay]
    .map(([on, paid]) => ({ on, price: paid }))
    .sort((a, b) => a.on.localeCompare(b.on))
    .slice(-MOST);
}

/** The time that is set now, as far as it says one. */
const timeOf = ({ price_at, price_time }: SipPlan) =>
  price_at === "OPEN" ? "09:15" : price_at === "CUSTOM" ? (price_time ?? "") : "15:30";

const minutesOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** Compares typed prices with the prices during those days, and suggests the time at which they match. */
export function OwnPriceTime({ plan, edits, onTime }: Props) {
  const orders = typedOrders(edits);
  const found = useQuery({
    queryKey: ["own-price-time", plan.symbol, orders],
    queryFn: () => stocksApi.orderTime(plan.symbol, orders, true),
    enabled: orders.length >= FEWEST,
    staleTime: Infinity,
    retry: false,
  });
  const use = useMutation({ mutationFn: onTime });

  const now = timeOf(plan);
  const fitsNow = (item: OrderTime["times"][number]) => item.since.slice(0, 5) <= now && now <= item.until.slice(0, 5);
  const times = found.data?.times ?? [];
  const others = times.filter((item) => !fitsNow(item));
  return (
    <div className="time-match" data-aside>
      <Clock size={16} aria-hidden />
      <div>
        <p role="status">{words()}</p>
        {others.length > 0 && (
          <div className="actions">
            {others.map((item) => (
              <Button key={item.time} disabled={use.isPending} onClick={() => use.mutate(item.time.slice(0, 5))}>
                Use {clockText(item.time)}
              </Button>
            ))}
          </div>
        )}
        <ErrorNote error={found.error ?? use.error} />
      </div>
    </div>
  );

  function words() {
    if (orders.length < FEWEST)
      return `Not sure of the time? Type the price you paid on ${FEWEST} or more purchases, and the time they match is suggested here.`;
    if (use.isPending) return "Getting the prices of that time…";
    if (found.isFetching) return `Comparing your ${orders.length} prices with those days…`;
    if (!found.data) return "Your prices could not be compared.";
    const { orders: compared } = found.data;
    if (compared.length < FEWEST)
      return "There are no prices during the day for most of these dates, so no time can be suggested. Set the prices yourself.";
    if (!times.length) {
      const never = compared.find((item) => !item.was_reached);
      return (
        <>
          <strong>No time matches your {compared.length} prices,</strong> so it can't be set automatically. Set the prices yourself.
          {never &&
            ` ${rupeesExact(never.price)} was never paid on ${longDate(never.on)}, when prices were ${rupeesExact(never.low)} to ${rupeesExact(never.high)}.`}
        </>
      );
    }
    const count = times[0].fits < compared.length ? `${times[0].fits} of your ${compared.length}` : `Your ${compared.length}`;
    const spans = times.map((item) => `${clockText(item.since)} to ${clockText(item.until)}`).join(" or ");
    // Older days only have prices by the hour, so they fit a long stretch
    const isWide = times.some((item) => minutesOf(item.until) - minutesOf(item.since) > 60);
    const narrow = isWide && "Prices from the last two months narrow it down.";
    if (others.length < times.length)
      return (
        <>
          <strong>
            {count} prices match {clockText(now)}, the time you set.
          </strong>{" "}
          They fit anywhere from {spans}. {narrow}
        </>
      );
    return (
      <>
        <strong>
          {count} prices match {spans}.
        </strong>{" "}
        Purchases without a typed price then get the price of that time. {narrow}
      </>
    );
  }
}
