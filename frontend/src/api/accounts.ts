import { type Id, type InTheWay, type Paged, type PageFilter, request, toQuery } from "./client";
import type { Entry } from "./entries";

export type AccountType = "SAVINGS" | "SALARY" | "CURRENT" | "CREDIT_CARD" | "WALLET" | "CASH";

/** What is owed on a card, or what is left of its limit. */
export type CardShows = "OWED" | "LEFT";

export type AccountInput = {
  type: AccountType;
  name: string;
  bank: string | null;
  last4: string | null;
  /** Picked by the user, such as #E5484D. */
  color: string | null;
  upi_ids: string[];
  /** For a credit card, what was owed. Without it the account follows its statements and transactions. */
  opening_balance: string | null;
  opened_on: string | null;
  low_balance: string | null;
  credit_limit: string | null;
  statement_day: number | null;
  due_day: number | null;
  card_shows: CardShows;
};

export type Account = AccountInput & {
  id: Id;
  /** One of ours until the user picks one. */
  color: string;
  closed_on: string | null;
  /** Less than zero when it is owed. */
  balance: string;
  available: string;
  next_due: string | null;
  is_low: boolean;
  last_used: boolean;
};

export type StatementLine = {
  on: string;
  amount: string;
  balance: string;
  label: string;
  source: string;
  ref: string;
  entry: Entry | null;
  /** The purchase or sale of a fund, stock or ETF behind it. */
  trade?: InTheWay | null;
  /** Made by a SIP, a recurring payment or a deposit that repeats. */
  is_recurring?: boolean;
};

/** Several accounts added up. */
export type Trend = {
  points: { date: string; balance: number }[];
  now: string;
  before: string;
  /** Opening balances of accounts that start within the period. */
  added: string;
  change: string;
};

/** The next payment of one plan. */
export type Planned = {
  kind: "PAYMENT" | "SIP" | "INSTALMENT" | "EMI" | "CARD_BILL";
  name: string;
  on: string;
  amount: string;
  is_estimate: boolean;
  ref: string;
  account_id: Id | null;
  account_name: string | null;
  /** The fund house, company or bank, for its logo. */
  issuer: string | null;
  isin: string | null;
  category_id: Id | null;
};

const at = (id: Id) => `/accounts/${id}`;

export const accountsApi = {
  list: () => request<Account[]>("/accounts"),
  trend: (filter: { account_id: Id[]; since?: string; until?: string }) => request<Trend>(`/accounts/trend${toQuery(filter)}`),
  planned: (filter: PageFilter & { account_id: Id[] }) =>
    request<Paged<Planned> & { month: string }>(`/accounts/planned${toQuery(filter)}`),
  get: (id: Id) => request<Account>(at(id)),
  save: (id: Id | null, body: AccountInput) =>
    id === null ? request<Account>("/accounts", { method: "POST", body }) : request<Account>(at(id), { method: "PUT", body }),
  /** With what a statement says. The rest can be filled in later. */
  add: (body: Pick<AccountInput, "type" | "name" | "bank" | "last4">) => request<Account>("/accounts", { method: "POST", body }),
  remove: (id: Id) => request<void>(at(id), { method: "DELETE" }),
  statement: (id: Id, page: { limit?: number; offset?: number }) =>
    request<{ total: number; items: StatementLine[] }>(`${at(id)}/statement${toQuery(page)}`),
  history: (id: Id, period: { since?: string; until?: string }) =>
    request<{ date: string; balance: number }[]>(`${at(id)}/history${toQuery(period)}`),
  correct: (id: Id, balance: string) => request<Account>(`${at(id)}/correction`, { method: "POST", body: { balance } }),
  close: (id: Id) => request<void>(`${at(id)}/closing`, { method: "PUT" }),
  reopen: (id: Id) => request<void>(`${at(id)}/closing`, { method: "DELETE" }),
};
