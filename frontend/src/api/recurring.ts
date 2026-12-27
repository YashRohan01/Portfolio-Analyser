import { type Id, type Paged, type PageFilter, request, toQuery } from "./client";
import type { IntervalUnit, RepeatOn } from "./sips";

export type Schedule = {
  interval_count: number;
  interval_unit: IntervalUnit;
  repeat_on: RepeatOn;
  /** The first payment, or the next one when a payment is changed. */
  start_date: string;
  end_date: string | null;
  installment_count: number | null;
};

export type RecurringInput = Schedule & {
  name: string;
  amount: string;
  account_id: Id;
  /** Left out, the rules pick it by the name. */
  category_id?: Id | null;
  note: string | null;
  /** What the money goes into: one of these or nothing. */
  investment_id: Id | null;
  loan_id: Id | null;
};

/** What only a payment that is changed here has. */
export type Plan = Omit<Schedule, "start_date" | "installment_count"> & {
  id: Id;
  category_id: Id | null;
  note: string | null;
  investment_id: Id | null;
  loan_id: Id | null;
  paid_count: number;
};

/** Anything that leaves an account again and again. SIPs, deposits and EMIs are changed on their own pages. */
export type Recurring = {
  kind: "PAYMENT" | "SIP" | "INSTALMENT" | "EMI";
  ref: string;
  name: string;
  /** The investment or loan it goes into, if that has another name. */
  into: string | null;
  amount: string;
  is_estimate: boolean;
  /** It is taken from the account by itself. */
  is_deducted: boolean;
  frequency: string;
  next_date: string | null;
  status: "ACTIVE" | "PAUSED" | "FINISHED";
  account_id: Id | null;
  account_name: string | null;
  /** The bank or company, for its logo. Empty if the name says it. */
  issuer: string | null;
  isin: string | null;
  plan: Plan | null;
};

/** Something regular payments can go into. A SIP or a recurring deposit pays itself, so only its account is chosen. */
export type RecurringLink = {
  kind: "INVESTMENT" | "LOAN" | "SIP" | "INSTALMENT";
  ref: string;
  name: string;
  detail: string;
  amount: string | null;
  frequency: string | null;
  next_date: string | null;
  account_id: Id | null;
};

export type RecurringPreview = { frequency: string; past_count: number; past_amount: string; next_date: string | null };

/** What was already recorded after a day that is to become the end. */
export type Later = { count: number; amount: string };

const at = (id: Id) => `/recurring/${id}`;

export const recurringApi = {
  list: (page: PageFilter) => request<Paged<Recurring> & { month: string }>(`/recurring${toQuery(page)}`),
  links: () => request<RecurringLink[]>("/recurring/links"),
  preview: (body: Schedule & { amount: string }) => request<RecurringPreview>("/recurring/preview", { method: "POST", body }),
  add: (body: RecurringInput & { add_past: boolean }) => request<void>("/recurring", { method: "POST", body }),
  change: (id: Id, body: RecurringInput & { remove_later?: boolean }) => request<void>(at(id), { method: "PUT", body }),
  later: (id: Id, day: string) => request<Later>(`${at(id)}/after${toQuery({ day })}`),
  pause: (id: Id, paused: boolean) => request<void>(`${at(id)}/paused`, { method: "PUT", body: { paused } }),
  skip: (id: Id) => request<void>(`${at(id)}/skip`, { method: "POST" }),
  remove: (id: Id) => request<void>(at(id), { method: "DELETE" }),
};
