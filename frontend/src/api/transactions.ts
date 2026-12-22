import { request, toQuery } from "./client";

export type Transaction = {
  id: number;
  scheme_code: number;
  scheme_name: string | null;
  sip_id: number | null;
  txn_type: "BUY" | "SELL";
  txn_date: string;
  nav_date: string | null;
  amount: string;
  nav: string;
  nav_is_custom: boolean;
  units: string;
  account_id: number | null;
};

export type TransactionInput = {
  scheme_code: number;
  txn_type: "BUY" | "SELL";
  txn_date: string;
  amount: string | null;
  units: string | null;
  /** A price of your own instead of the published NAV. */
  nav: string | null;
  /** Paid from, or into for a sale. */
  account_id: number | null;
};

export const transactionsApi = {
  list: (filter: { scheme_code?: string; sip_id?: number; limit?: number; offset?: number }) =>
    request<{ total: number; items: Transaction[] }>(`/transactions${toQuery(filter)}`),
  save: (id: number | null, body: TransactionInput) =>
    id === null
      ? request<Transaction>("/transactions", { method: "POST", body })
      : request<Transaction>(`/transactions/${id}`, { method: "PUT", body }),
  remove: (id: number) => request<void>(`/transactions/${id}`, { method: "DELETE" }),
  nav: (scheme_code: number, on: string) => request<{ nav: string; nav_date: string }>(`/transactions/nav${toQuery({ scheme_code, on })}`),
};
