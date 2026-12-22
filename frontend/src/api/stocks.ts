import { request, toQuery } from "./client";
import type { OpenLot, Sale } from "./portfolio";

export type Stock = { symbol: string; name: string; exchange: string; kind: "STOCK" | "ETF"; sector: string | null };

export type StockTransaction = {
  id: number;
  symbol: string;
  name: string;
  txn_type: "BUY" | "SELL";
  trade_date: string;
  quantity: number;
  price: string;
  charges: string;
  amount: string;
  account_id: number | null;
};

export type StockTransactionInput = {
  symbol: string;
  txn_type: "BUY" | "SELL";
  trade_date: string;
  quantity: number;
  price: string;
  charges: string;
  /** Paid from, or into for a sale. */
  account_id: number | null;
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
  dividends: { on: string; per_share: string; shares: string; amount: string }[];
  splits: { on: string; ratio: string }[];
  open_lots: OpenLot[];
  sales: Sale[];
};

export const stocksApi = {
  search: (q: string) => request<Stock[]>(`/stocks/search${toQuery({ q })}`),
  quote: (symbol: string, on: string) => request<{ price: string; price_date: string }>(`/stocks/quote${toQuery({ symbol, on })}`),
  transactions: (filter: { symbol?: string; limit?: number; offset?: number }) =>
    request<{ total: number; items: StockTransaction[] }>(`/stocks/transactions${toQuery(filter)}`),
  save: (id: number | null, body: StockTransactionInput) =>
    id === null
      ? request<StockTransaction>("/stocks/transactions", { method: "POST", body })
      : request<StockTransaction>(`/stocks/transactions/${id}`, { method: "PUT", body }),
  remove: (id: number) => request<void>(`/stocks/transactions/${id}`, { method: "DELETE" }),
  holding: (symbol: string) => request<StockHolding>(`/portfolio/stocks/${encodeURIComponent(symbol)}`),
};
