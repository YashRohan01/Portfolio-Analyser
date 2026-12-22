import { type Paged, type PageFilter, request, toQuery } from "./client";
import type { OpenLot, Sale } from "./portfolio";

/** Everything that is not a fund, stock or ETF: deposits, bonds, metals, accounts, property and more. */

export type Method = "DEPOSIT" | "RECURRING" | "ACCOUNT" | "UNITS" | "VALUE";
export type EntryKind = "DEPOSIT" | "WITHDRAW" | "BUY" | "SELL" | "VALUE" | "RATE" | "INCOME";
export type Values = Record<string, string | null>;

export type AssetField = {
  name: string;
  label: string;
  kind: "text" | "money" | "price" | "quantity" | "percent" | "date" | "past_date" | "choice";
  required: boolean;
  hint: string | null;
  /** Shown inside the empty field. */
  example: string | null;
  options: { value: string; label: string }[];
  default: string | null;
  /** Asked only when adding. */
  opening: boolean;
  /** Rarely changed, so it is kept under "More details". */
};

export type AssetKind = {
  key: string;
  name: string;
  group: string;
  method: Method;
  about: string;
  unit: string | null;
  entry_kinds: EntryKind[];
  labels: string[];
  fields: AssetField[];
  rates: { since: string; rate: string }[];
  /** What is there stays, but no new ones can be added. */
  retired: boolean;
};

export type EntryInput = {
  kind: EntryKind;
  entry_date: string;
  amount?: string | null;
  quantity?: string | null;
  price?: string | null;
  charges?: string;
  rate?: string | null;
  label?: string | null;
  monthly?: boolean;
  until?: string | null;
  /** When it isn't the account of the asset. */
  account_id?: number | null;
};

export type Entry = Required<EntryInput> & { id: number };

export type Asset = {
  id: number;
  type: string;
  type_name: string;
  group: string;
  method: Method;
  unit: string | null;
  name: string;
  institution: string | null;
  start_date: string | null;
  maturity_date: string | null;
  closed_on: string | null;
  closed_amount: string | null;
  /** Paid from, and paid into when it was closed. */
  account_id: number | null;
  closed_account_id: number | null;
  /** The account that a savings account became. */
  moved_to_id: number | null;
  values: Values;
  invested: string;
  value: string;
  unrealised_gain: string;
  realised_gain: string;
  income: string;
  total_gain: string;
  gain_ratio: string | null;
  yearly_return: number | null;
  rate: string | null;
  maturity_value: string | null;
  units: string | null;
  average_cost: string | null;
  price: string | null;
  price_date: string | null;
  price_is_estimate: boolean;
};

export type Payment = { on: string; amount: string };

/** What a deposit comes to, by the general rule and beside the user's own figures. */
export type Estimate = {
  on: string;
  current_amount: string;
  maturity_amount: string;
  calculated_current: string;
  calculated_maturity: string;
  current_differs: boolean;
  maturity_differs: boolean;
  rules: string;
};

export type InterestStep = { begin: string; end: string; days: number; opening: string; added: string; interest: string; closing: string };

const at = (id: number) => `/investments/${id}`;

export const assetsApi = {
  types: () => request<AssetKind[]>("/investments/types"),
  get: (id: number) => request<Asset>(at(id)),
  entries: (id: number, page: PageFilter) => request<Paged<Entry>>(`${at(id)}/entries${toQuery(page)}`),
  payouts: (id: number, page: PageFilter) => request<Paged<Payment>>(`${at(id)}/payouts${toQuery(page)}`),
  credited: (id: number, page: PageFilter) => request<Paged<Payment>>(`${at(id)}/credited${toQuery(page)}`),
  lots: (id: number, page: PageFilter) => request<Paged<OpenLot>>(`${at(id)}/lots${toQuery(page)}`),
  sales: (id: number, page: PageFilter) => request<Paged<Sale>>(`${at(id)}/sales${toQuery(page)}`),
  interest: (id: number, page: PageFilter) => request<Paged<InterestStep> & { rules: string }>(`${at(id)}/interest${toQuery(page)}`),
  estimate: (type: string, values: Values) => request<Estimate>("/investments/estimate", { method: "POST", body: { type, values } }),
  add: (type: string, values: Values, account_id: number | null) =>
    request<{ id: number }>("/investments", { method: "POST", body: { type, values, account_id } }),
  change: (id: number, values: Values, account_id: number | null) =>
    request<void>(at(id), { method: "PUT", body: { values, account_id } }),
  remove: (id: number) => request<void>(at(id), { method: "DELETE" }),
  close: (id: number, body: { closed_on: string; amount: string; account_id: number | null }) =>
    request<void>(`${at(id)}/closing`, { method: "PUT", body }),
  reopen: (id: number) => request<void>(`${at(id)}/closing`, { method: "DELETE" }),
  /** Answers with the id of the account it became. */
  moveToAccounts: (id: number) => request<{ id: number }>(`${at(id)}/move-to-accounts`, { method: "POST" }),
  saveEntry: (id: number, entry: number | null, body: EntryInput) =>
    entry === null
      ? request<void>(`${at(id)}/entries`, { method: "POST", body })
      : request<void>(`${at(id)}/entries/${entry}`, { method: "PUT", body }),
  removeEntry: (id: number, entry: number) => request<void>(`${at(id)}/entries/${entry}`, { method: "DELETE" }),
};
