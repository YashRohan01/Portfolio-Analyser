import type { SaleIn, TradeIn } from "../api/trades";
import { longDate } from "./format";

/** A purchase or sale while it is being checked. Empty figures are worked out from the others. */
export type Trade = {
  id: number;
  kind: "BUY" | "SELL";
  date: string;
  amount: string | null;
  units: string | null;
  everything: boolean;
  nav: string | null;
};

export const tradeOf = (id: number, kind: Trade["kind"], date: string, more: Partial<Trade> = {}): Trade => ({
  amount: null,
  units: null,
  everything: false,
  nav: null,
  ...more,
  id,
  kind,
  date,
});

export const isComplete = (trade: Trade) => !!trade.date && (trade.everything || !!trade.amount || !!trade.units);

export const toSale = ({ date, amount, units, everything, nav }: Trade): SaleIn => ({
  date,
  ...(everything ? { everything } : { ...(amount ? { amount } : {}), ...(units ? { units } : {}) }),
  ...(nav ? { nav } : {}),
});
export const toTrade = (trade: Trade): TradeIn => ({ kind: trade.kind, ...toSale(trade) });

/** What is still missing before it can be saved. */
export function unfinished(trades: Trade[]): string | false {
  const open = trades.find((trade) => !isComplete(trade));
  return !!open && `Enter the amount or the units of the ${open.kind === "BUY" ? "purchase" : "sale"} on ${longDate(open.date)}`;
}
