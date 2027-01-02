import { type Id, request, toQuery } from "./client";
import type { Narrowing } from "./transactions";

export type EntryKind = "EXPENSE" | "INCOME" | "TRANSFER";
/** What to do the next time the same payee turns up. */
export type Remember = "ALWAYS" | "ASK" | "ONCE";

export type Entry = {
  id: Id;
  kind: EntryKind | "CORRECTION";
  account_id: Id;
  account_name: string;
  to_account_id: Id | null;
  to_account_name: string | null;
  entry_date: string;
  /** Such as 14:05:00. Empty when nobody knows it. */
  entry_time: string | null;
  amount: string;
  payee: string | null;
  /** The subcategory if it has one, otherwise the main category. */
  category_id: Id | null;
  /** Of the main category. */
  category_name: string | null;
  subcategory_name: string | null;
  /** Those that fit, while it has none. Only in lists. */
  category_options: Id[];
  note: string | null;
  source: "TYPED" | "VOICE" | "STATEMENT" | "RECURRING";
};

export type EntryInput = {
  kind: EntryKind;
  account_id: Id;
  to_account_id: Id | null;
  entry_date: string;
  /** Left out, it stays as it was. */
  entry_time?: string | null;
  amount: string;
  payee: string | null;
  /** Left out of a new one, it is the suggested one. */
  category_id?: Id | null;
  note: string | null;
  /** Set when it was spoken. */
  voice_request_id?: Id;
  remember?: Remember;
};

export type EntryFilter = Narrowing & {
  kind?: string;
  /** A main category stands for its subcategories too. */
  category_id?: Id | Id[];
  uncategorised?: boolean;
  limit?: number;
  offset?: number;
};

export type EntryDraft = Partial<Pick<EntryInput, "kind" | "account_id" | "to_account_id" | "entry_date" | "amount" | "payee">>;
export type EntryWarning = { kind: string; text: string };

export type SpendingPart = {
  ref: Id | null;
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
  save: (id: Id | null, body: EntryInput) =>
    id === null
      ? request<Entry>("/entries", { method: "POST", body })
      : request<Entry>(`/entries/${id}`, { method: "PUT", body }),
  /** All of them, or none. */
  addSeveral: (entries: EntryInput[]) => request<void>("/entries/several", { method: "POST", body: { entries } }),
  remove: (id: Id) => request<void>(`/entries/${id}`, { method: "DELETE" }),
  check: (draft: EntryDraft, entry_id?: Id) =>
    request<EntryWarning[]>(`/entries/check${toQuery({ entry_id })}`, { method: "POST", body: draft }),
  payees: (q: string) => request<{ payee: string; count: number }[]>(`/entries/payees${toQuery({ q })}`),
  /** Notes the user wrote before that fit what is typed. */
  notes: (q: string) => request<{ note: string }[]>(`/entries/notes${toQuery({ q })}`),
  spending: (filter: { since?: string; until?: string; account_id?: Id[] }) =>
    request<Spending>(`/entries/spending${toQuery(filter)}`),
};
