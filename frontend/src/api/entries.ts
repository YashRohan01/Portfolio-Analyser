import { request, toQuery } from "./client";

export type EntryKind = "EXPENSE" | "INCOME" | "TRANSFER";
/** What to do the next time the same payee turns up. */
export type Remember = "ALWAYS" | "ASK" | "ONCE";

export type Entry = {
  id: number;
  kind: EntryKind | "CORRECTION";
  account_id: number;
  account_name: string;
  to_account_id: number | null;
  to_account_name: string | null;
  entry_date: string;
  amount: string;
  payee: string | null;
  /** The subcategory if it has one, otherwise the main category. */
  category_id: number | null;
  /** Of the main category. */
  category_name: string | null;
  subcategory_name: string | null;
  /** Those that fit, while it has none. Only in lists. */
  category_options: number[];
  note: string | null;
  source: "TYPED" | "VOICE" | "STATEMENT";
};

export type EntryInput = {
  kind: EntryKind;
  account_id: number;
  to_account_id: number | null;
  entry_date: string;
  amount: string;
  payee: string | null;
  category_id: number | null;
  note: string | null;
  /** Set when it was spoken. */
  voice_request_id?: number;
  remember?: Remember;
};

export type EntryFilter = {
  kind?: string;
  account_id?: number[];
  category_id?: number;
  uncategorised?: boolean;
  q?: string;
  since?: string;
  until?: string;
  limit?: number;
  offset?: number;
};

export type EntryDraft = Partial<Pick<EntryInput, "kind" | "account_id" | "to_account_id" | "entry_date" | "amount" | "payee">>;
export type EntryWarning = { kind: string; text: string };

export type SpendingPart = {
  ref: number | null;
  name: string;
  amount: string;
  share: number;
  previous: string;
  /** The subcategories of a category, or the categories of an account. */
  parts: SpendingPart[];
};

export type Spending = {
  since: string;
  until: string;
  previous_since: string;
  previous_until: string;
  total: string;
  previous: string;
  count: number;
  step: "DAY" | "WEEK" | "MONTH";
  points: { date: string; amount: number }[];
  by_category: SpendingPart[];
  by_payee: SpendingPart[];
  by_account: SpendingPart[];
};

export const entriesApi = {
  list: (filter: EntryFilter) => request<{ total: number; items: Entry[] }>(`/entries${toQuery(filter)}`),
  save: (id: number | null, body: EntryInput) =>
    id === null
      ? request<Entry>("/entries", { method: "POST", body })
      : request<Entry>(`/entries/${id}`, { method: "PUT", body }),
  remove: (id: number) => request<void>(`/entries/${id}`, { method: "DELETE" }),
  check: (draft: EntryDraft, entry_id?: number) =>
    request<EntryWarning[]>(`/entries/check${toQuery({ entry_id })}`, { method: "POST", body: draft }),
  payees: (q: string) => request<{ payee: string; count: number }[]>(`/entries/payees${toQuery({ q })}`),
  spending: (filter: { since?: string; until?: string; account_id?: number[] }) =>
    request<Spending>(`/entries/spending${toQuery(filter)}`),
};
