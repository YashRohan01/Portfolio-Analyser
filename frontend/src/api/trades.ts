import { type Id, request } from "./client";
import type { PriceAt } from "./stocks";

/** The amount, the units or everything that is held. A typed price replaces the one of the day. */
export type SaleIn = { date: string; amount?: string; units?: string; everything?: boolean; nav?: string };
export type TradeIn = SaleIn & { kind: "BUY" | "SELL" };

export type TradesIn = ({ scheme_code: number } | { symbol: string; price_at: PriceAt }) & {
  trades: TradeIn[];
  account_id: Id | null;
  voice_request_id?: Id;
};

/** What one trade comes to. Null while its price isn't known. */
export type TradeFigures = {
  nav: string | null;
  nav_date: string | null;
  amount: string | null;
  units: string | null;
  note: string | null;
};

/** What the user will have once it is all saved. */
export type TradeTotals = {
  /** In what is still held. */
  invested: string;
  units: string;
  /** Received from sales. */
  sold: string;
  /** Also counts what the user already had of it. */
  with_earlier: boolean;
  /** In the order they were sent. For a SIP only its sales. */
  trades: TradeFigures[];
  /** Why it can't be saved like this. */
  problem: string | null;
};

export const tradesApi = {
  totals: (body: TradesIn) => request<TradeTotals>("/trades/totals", { method: "POST", body }),
  add: (body: TradesIn) => request<void>("/trades", { method: "POST", body }),
};
