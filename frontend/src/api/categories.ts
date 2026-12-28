import { type Id, request, toQuery } from "./client";

/** What a payment is. Both kinds share the same categories. */
export type PaymentKind = "EXPENSE" | "INCOME";
/** One with a parent is a subcategory. */
export type Category = {
  id: Id;
  parent_id: Id | null;
  key: string | null;
  name: string;
  is_hidden: boolean;
};

export type Suggestion = {
  /** A subcategory when one fits, otherwise a main category. */
  category_id: Id | null;
  reason: "REMEMBERED" | "KEYWORD" | "MERCHANT" | "WORDS" | "ASK" | "UNKNOWN";
  /** All that fit, when there are several. */
  options: Id[];
};

export type RuleInput = {
  kind: PaymentKind;
  match: "PAYEE" | "KEYWORD";
  text: string;
  /** Empty means ask each time. */
  category_id: Id | null;
  apply_to: "NONE" | "UNCATEGORISED" | "ALL";
};

export type Rule = Omit<RuleInput, "apply_to"> & {
  id: Id;
  category_name: string | null;
  subcategory_name: string | null;
  used: number;
};

export const categoriesApi = {
  list: () => request<Category[]>("/categories"),
  add: (body: { name: string; parent_id: Id | null }) =>
    request<Category>("/categories", { method: "POST", body }),
  change: (id: Id, body: { name?: string; is_hidden?: boolean }) =>
    request<Category>(`/categories/${id}`, { method: "PATCH", body }),
  suggest: (payee: string, kind: PaymentKind, note?: string) =>
    request<Suggestion>(`/categories/suggestion${toQuery({ payee, kind, note })}`),
  rules: (page: { q?: string; limit?: number; offset?: number }) =>
    request<{ total: number; items: Rule[] }>(`/rules${toQuery(page)}`),
  saveRule: (id: Id | null, body: RuleInput) =>
    id === null
      ? request<Rule & { changed: number }>("/rules", { method: "POST", body })
      : request<Rule & { changed: number }>(`/rules/${id}`, { method: "PUT", body }),
  removeRule: (id: Id) => request<void>(`/rules/${id}`, { method: "DELETE" }),
};
