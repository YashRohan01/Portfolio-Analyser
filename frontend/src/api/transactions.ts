import { type Id, type Paged, type PageFilter, request, toQuery } from "./client";

export type Transaction = {
  id: Id;
  scheme_code: number;
  scheme_name: string | null;
  sip_id: Id | null;
  txn_type: "BUY" | "SELL";
  txn_date: string;
  nav_date: string | null;
  /** Paid, or received. */
  amount: string;
  /** Without the stamp duty of a purchase. */
  invested: string;
  nav: string;
  nav_is_custom: boolean;
  units: string;
  account_id: Id | null;
};

/** What every tab of the transactions page is narrowed down to. */
export type Narrowing = {
  /** Words, each found somewhere in the row, or an amount. */
  q?: string;
  account_id?: Id[];
  since?: string;
  until?: string;
  lowest?: string;
  highest?: string;
};

export type TransactionCounts = {
  bank: number;
  funds: number;
  stocks: number;
  etfs: number;
  fixed_deposits: number;
  other_assets: number;
};

export type TransactionInput = {
  scheme_code: number;
  txn_type: "BUY" | "SELL";
  txn_date: string;
  amount: string | null;
  /** What was left of the amount after stamp duty. Worked out if it is null. */
  invested: string | null;
  units: string | null;
  /** A price of your own instead of the published NAV. */
  nav: string | null;
  /** Paid from, or into for a sale. */
  account_id: Id | null;
};

export const transactionsApi = {
  list: (filter: PageFilter & Narrowing & { scheme_code?: string; sip_id?: Id; txn_type?: string; by_sip?: boolean }) =>
    request<Paged<Transaction>>(`/transactions${toQuery(filter)}`),
  counts: (filter: Narrowing) => request<TransactionCounts>(`/transactions/counts${toQuery(filter)}`),
  save: (id: Id | null, body: TransactionInput) =>
    id === null
      ? request<Transaction>("/transactions", { method: "POST", body })
      : request<Transaction>(`/transactions/${id}`, { method: "PUT", body }),
  remove: (id: Id) => request<void>(`/transactions/${id}`, { method: "DELETE" }),
  nav: (scheme_code: number, on: string) => request<{ nav: string; nav_date: string }>(`/transactions/nav${toQuery({ scheme_code, on })}`),
};
