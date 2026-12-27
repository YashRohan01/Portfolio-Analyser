import { type Id, type Paged, type PageFilter, request, toQuery } from "./client";

export type GoalKind = "EMERGENCY" | "HOUSE" | "EDUCATION" | "WEDDING" | "VEHICLE" | "TRAVEL" | "RETIREMENT" | "LOAN" | "OTHER";
export type ReturnKind = "SHARES" | "DEBT" | "GOLD" | "CASH" | "OTHER";
export type GoalStatus = "ON_TRACK" | "NEARLY" | "BEHIND" | "NOTHING_LINKED" | "DONE";
export type LinkType = "MUTUAL_FUND" | "STOCK" | "INVESTMENT" | "ACCOUNT";

/** A share of an investment in percent, or rupees in an account. */
export type LinkInput = {
  asset_type: LinkType;
  ref: string;
  share: string | null;
  amount: string | null;
  /** SIPs and other regular payments into it count too, in the same share. */
  counts_regular: boolean;
};

export type GoalInput = {
  kind: GoalKind;
  name: string;
  /** In today's money. */
  target_amount: string;
  target_date: string;
  /** Percent a year. */
  inflation: string;
  /** Besides SIPs and other linked payments. */
  monthly: string;
  monthly_in: ReturnKind;
  links: LinkInput[];
};

export type Goal = Omit<GoalInput, "links"> & {
  /** Null in a preview. */
  id: Id | null;
  priced_on: string;
  done_on: string | null;
  status: GoalStatus;
  /** Its date is today or has passed. */
  is_due: boolean;
  /** Needed on the date, after prices rose. */
  target: string;
  now: string;
  each_month: string;
  expected: string;
  low: string;
  high: string;
  /** What is expected as a part of the target: 0.8 for 80%. */
  reached: string;
  more_each_month: string | null;
  enough_on: string | null;
  sold: number;
};

export type GoalLink = LinkInput & {
  id: Id | null;
  name: string;
  detail: string;
  value: string;
  each_month: string;
  /** Percent a year it is expected to bring. */
  rate: string;
  rate_is_own: boolean;
  matures_on: string | null;
  is_gone: boolean;
  /** Its part of what was sold, until the user says where that went. */
  sold: string | null;
};

export type GoalPoint = { date: string; low: number; expected: number; high: number; target: number };

export type GoalDetail = Goal & {
  id: Id;
  links: GoalLink[];
  points: GoalPoint[];
  past: { index: string; years: number; low: number; middle: number; high: number; since: string } | null;
};

export type GoalList = Paged<Goal & { id: Id }> & {
  running: number;
  on_track: number;
  more_each_month: string;
  invested: string;
  without_goal: string;
};

export type GoalChoice = Pick<GoalLink, "asset_type" | "ref" | "name" | "detail" | "value" | "each_month"> & {
  returns: ReturnKind;
  free_share: string | null;
  free_amount: string | null;
};

export type GoalOf = { id: Id; name: string; kind: GoalKind; share: string };

type Rates = Record<"shares" | "debt" | "gold" | "cash" | "other", string>;
export type ExpectedReturns = Rates & { spread: Record<ReturnKind, number>; usual: Record<ReturnKind, number> };

const at = (id: Id) => `/goals/${id}`;

export const goalsApi = {
  list: (page: PageFilter = {}) => request<GoalList>(`/goals${toQuery(page)}`),
  get: (id: Id) => request<GoalDetail>(at(id)),
  preview: (body: GoalInput & { goal_id: Id | null }) => request<Goal>("/goals/preview", { method: "POST", body }),
  choices: (filter: PageFilter & { text?: string; goal_id?: Id }) => request<Paged<GoalChoice>>(`/goals/choices${toQuery(filter)}`),
  of: (asset_type: string, ref: string) => request<GoalOf[]>(`/goals/of${toQuery({ asset_type, ref })}`),
  add: (body: GoalInput) => request<GoalDetail>("/goals", { method: "POST", body }),
  change: (id: Id, body: GoalInput) => request<void>(at(id), { method: "PUT", body }),
  remove: (id: Id) => request<void>(at(id), { method: "DELETE" }),
  setDone: (id: Id, done: boolean) => request<void>(`${at(id)}/done`, { method: "PUT", body: { done } }),
  setOrder: (ids: Id[]) => request<void>("/goals/order", { method: "PUT", body: { ids } }),
  /** Without an account the money was spent. */
  answerSale: (link: Id, account_id: Id | null) => request<void>(`/goals/links/${link}/sold`, { method: "POST", body: { account_id } }),
  returns: () => request<ExpectedReturns>("/goals/returns"),
  setReturns: (body: Rates) => request<void>("/goals/returns", { method: "PUT", body }),
};
