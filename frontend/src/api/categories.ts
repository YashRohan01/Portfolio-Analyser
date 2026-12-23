import { request, toQuery } from "./client";

export type CategoryKind = "EXPENSE" | "INCOME";
/** One with a parent is a subcategory. */
export type Category = {
  id: number;
  parent_id: number | null;
  key: string | null;
  kind: CategoryKind;
  name: string;
  is_hidden: boolean;
};

export type Suggestion = {
  /** A subcategory when one fits, otherwise a main category. */
  category_id: number | null;
  reason: "REMEMBERED" | "KEYWORD" | "MERCHANT" | "WORDS" | "CLASH" | "ASK" | "UNKNOWN";
  /** The categories to choose from, when several fit. */
  options: number[];
};

export type RuleInput = {
  kind: CategoryKind;
  match: "PAYEE" | "KEYWORD";
  text: string;
  /** Empty means ask each time. */
  category_id: number | null;
  apply_to: "NONE" | "UNCATEGORISED" | "ALL";
};

export type Rule = Omit<RuleInput, "apply_to"> & {
  id: number;
  category_name: string | null;
  subcategory_name: string | null;
  used: number;
};

export const categoriesApi = {
  list: () => request<Category[]>("/categories"),
  add: (body: { kind: CategoryKind; name: string; parent_id: number | null }) =>
    request<Category>("/categories", { method: "POST", body }),
  change: (id: number, body: { name?: string; is_hidden?: boolean }) =>
    request<Category>(`/categories/${id}`, { method: "PATCH", body }),
  suggest: (payee: string, kind: CategoryKind, note?: string) =>
    request<Suggestion>(`/categories/suggestion${toQuery({ payee, kind, note })}`),
  rules: (page: { q?: string; limit?: number; offset?: number }) =>
    request<{ total: number; items: Rule[] }>(`/rules${toQuery(page)}`),
  saveRule: (id: number | null, body: RuleInput) =>
    id === null
      ? request<Rule & { changed: number }>("/rules", { method: "POST", body })
      : request<Rule & { changed: number }>(`/rules/${id}`, { method: "PUT", body }),
  removeRule: (id: number) => request<void>(`/rules/${id}`, { method: "DELETE" }),
};
