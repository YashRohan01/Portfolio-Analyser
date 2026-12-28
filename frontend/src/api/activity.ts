import { type Id, type InTheWay, type Paged, type PageFilter, request, toQuery } from "./client";

export type About =
  | "FUND"
  | "STOCK"
  | "SIP"
  | "ASSET"
  | "LOAN"
  | "ACCOUNT"
  | "PAYMENT"
  | "RECURRING"
  | "GOAL"
  | "FAMILY"
  | "CATEGORY"
  | "STATEMENT"
  | "UNDO"
  | "OTHER";
export type Area = "INVESTMENTS" | "MONEY";

export type Place = {
  page:
    | "FUND"
    | "STOCK"
    | "SIP"
    | "ASSET"
    | "ACCOUNT"
    | "GOAL"
    | "STATEMENT"
    | "PAYMENTS"
    | "RECURRING"
    | "LOANS"
    | "GOALS"
    | "CATEGORIES"
    | "FAMILY";
  /** Whose page: a scheme code, a symbol or an id. */
  ref: string | null;
  /** The transaction on it, if it is still there, and its day. */
  show: Id | null;
  on: string | null;
};

export type Activity = {
  id: Id;
  about: About;
  title: string;
  detail: string | null;
  /** Kosh did it on its own, such as a SIP purchase that came up. */
  by_app: boolean;
  on: string;
  undone_on: string | null;
  can_undo: boolean;
  can_put_back: boolean;
  /** Where it happened. Empty when nothing of it is left. */
  place: Place | null;
};

export type UndoPlan = {
  /** What was done later with the same things, and has to go with them. */
  later_count: number;
  /** The newest of those. */
  later: Activity[];
  /** Why it can't be undone, in words. */
  problem: string | null;
  /** The transaction behind the problem. */
  in_the_way: InTheWay | null;
};

/** The server takes this many at once. */
export const MOST_AT_ONCE = 100;

export const activityApi = {
  list: (filter: PageFilter & { area?: Area }) => request<Paged<Activity>>(`/activity${toQuery(filter)}`),
  check: (ids: Id[]) => request<UndoPlan>("/activity/undo/check", { method: "POST", body: { ids } }),
  undo: (body: { ids: Id[]; later_count: number }) => request<{ id: Id; count: number }>("/activity/undo", { method: "POST", body }),
  putBack: (id: Id) => request<{ id: Id; count: number }>(`/activity/${id}/put-back`, { method: "POST" }),
};
