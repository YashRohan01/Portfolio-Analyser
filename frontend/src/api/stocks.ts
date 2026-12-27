import { type Id, type Paged, type PageFilter, request, toQuery } from "./client";
import type { MarketDetail, PriceHistory, PricePoint, WhatIf, WhatIfInput } from "./market";
import type { OpenLot, Sale } from "./portfolio";
import type { Narrowing } from "./transactions";

export type Stock = { symbol: string; name: string; exchange: string; kind: "STOCK" | "ETF"; sector: string | null; isin?: string | null };

/** The price when the market opens, when it closes, or at a time in between. */
export type PriceAt = "OPEN" | "CLOSE" | "CUSTOM";

/** `price_at` differs from what was asked if there is no price for that time. */
export type StockQuote = { price: string; price_date: string; price_at: PriceAt };

/** `times` has the best one first, and is empty if no time fits. `orders` has those that could be compared. */
export type OrderTime = {
  times: { time: string; since: string; until: string; fits: number }[];
  /** `was_reached` is false if that price was never paid on the day. */
  orders: { on: string; price: string; low: string; high: string; was_reached: boolean }[];
};

export type StockTransaction = {
  id: Id;
  symbol: string;
  name: string;
  txn_type: "BUY" | "SELL";
  trade_date: string;
  quantity: number;
  price: string;
  charges: string;
  amount: string;
  account_id: Id | null;
  sip_id: Id | null;
};

export type StockTransactionInput = {
  symbol: string;
  txn_type: "BUY" | "SELL";
  trade_date: string;
  quantity: number;
  price: string;
  charges: string;
  /** Paid from, or into for a sale. */
  account_id: Id | null;
};

export type StockHolding = {
  symbol: string;
  name: string;
  exchange: string;
  kind: "STOCK" | "ETF";
  units: string;
  invested: string;
  average_cost: string;
  price: string;
  price_date: string | null;
  value: string;
  unrealised_gain: string;
  realised_gain: string;
  dividend_total: string;
};

export type Dividend = { on: string; per_share: string; shares: string; amount: string };

/** Any stock or ETF, held or not. */
export type StockDetail = MarketDetail & {
  stock: Stock;
  dividend_yield: number | null;
  dividends: PricePoint[];
  splits: { on: string; ratio: string }[];
};

export type StockYear = { ends: string; revenue: number | null; profit: number | null; equity: number | null; debt: number | null };

export type StockFundamentals = {
  market_cap: number | null;
  price_to_earnings: number | null;
  price_to_book: number | null;
  return_on_equity: number | null;
  debt_to_equity: number | null;
  earnings_per_share: number | null;
  years: StockYear[];
};

export type HoldingFund = { scheme_code: number; name: string; weight: number; month: string };

const at = (symbol: string) => `/stocks/${encodeURIComponent(symbol)}`;
const mine = (symbol: string) => `/portfolio/stocks/${encodeURIComponent(symbol)}`;

export const stocksApi = {
  search: (q: string) => request<Stock[]>(`/stocks/search${toQuery({ q })}`),
  quote: (symbol: string, on: string, when: { price_at: PriceAt; price_time: string | null }) =>
    request<StockQuote>(`/stocks/quote${toQuery({ symbol, on, price_at: when.price_at, price_time: when.price_time ?? undefined })}`),
  orderTime: (symbol: string, orders: { on: string; price: string }[], skip_unknown = false) =>
    request<OrderTime>("/stocks/order-time", { method: "POST", body: { symbol, orders, skip_unknown } }),
  transactions: (filter: PageFilter & Narrowing & { symbol?: string; kind?: Stock["kind"]; txn_type?: string }) =>
    request<Paged<StockTransaction>>(`/stocks/transactions${toQuery(filter)}`),
  save: (id: Id | null, body: StockTransactionInput) =>
    id === null
      ? request<StockTransaction>("/stocks/transactions", { method: "POST", body })
      : request<StockTransaction>(`/stocks/transactions/${id}`, { method: "PUT", body }),
  remove: (id: Id) => request<void>(`/stocks/transactions/${id}`, { method: "DELETE" }),
  holding: (symbol: string) => request<StockHolding>(mine(symbol)),
  lots: (symbol: string, page: PageFilter) => request<Paged<OpenLot>>(`${mine(symbol)}/lots${toQuery(page)}`),
  sales: (symbol: string, page: PageFilter) => request<Paged<Sale>>(`${mine(symbol)}/sales${toQuery(page)}`),
  dividends: (symbol: string, page: PageFilter) => request<Paged<Dividend>>(`${mine(symbol)}/dividends${toQuery(page)}`),
  details: (symbol: string) => request<StockDetail>(`${at(symbol)}/details`),
  prices: (symbol: string, period: { since?: string; until?: string }) => request<PriceHistory>(`${at(symbol)}/prices${toQuery(period)}`),
  whatIf: (symbol: string, input: WhatIfInput) => request<WhatIf>(`${at(symbol)}/what-if${toQuery(input)}`),
  fundamentals: (symbol: string) => request<StockFundamentals>(`${at(symbol)}/fundamentals`),
  funds: (symbol: string, page: PageFilter) =>
    request<Paged<HoldingFund> & { funds_checked: number; credit: string; credit_url: string }>(`${at(symbol)}/funds${toQuery(page)}`),
};
