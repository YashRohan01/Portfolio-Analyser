import { request } from "./client";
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
  options: { value: string; label: string }[];
  default: string | null;
  /** Asked only when adding. */
  opening: boolean;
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
  payouts: { on: string; amount: string }[];
  credited: { on: string; amount: string }[];
  entries: Entry[];
  open_lots: OpenLot[];
  sales: Sale[];
};

export type AssetEvent = {
  investment_id: number;
  name: string;
  type_name: string;
  what: "MATURITY" | "INSTALMENT" | "INTEREST";
  on: string;
  amount: string | null;
};

const at = (id: number) => `/investments/${id}`;

export const assetsApi = {
  types: () => request<AssetKind[]>("/investments/types"),
  upcoming: () => request<AssetEvent[]>("/investments/upcoming"),
  get: (id: number) => request<Asset>(at(id)),
  add: (type: string, values: Values) => request<{ id: number }>("/investments", { method: "POST", body: { type, values } }),
  change: (id: number, values: Values) => request<void>(at(id), { method: "PUT", body: { values } }),
  remove: (id: number) => request<void>(at(id), { method: "DELETE" }),
  close: (id: number, body: { closed_on: string; amount: string }) => request<void>(`${at(id)}/closing`, { method: "PUT", body }),
  reopen: (id: number) => request<void>(`${at(id)}/closing`, { method: "DELETE" }),
  saveEntry: (id: number, entry: number | null, body: EntryInput) =>
    entry === null
      ? request<void>(`${at(id)}/entries`, { method: "POST", body })
      : request<void>(`${at(id)}/entries/${entry}`, { method: "PUT", body }),
  removeEntry: (id: number, entry: number) => request<void>(`${at(id)}/entries/${entry}`, { method: "DELETE" }),
};
