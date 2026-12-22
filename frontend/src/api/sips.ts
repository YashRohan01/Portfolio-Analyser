import { request, toQuery } from "./client";
import type { HoldingLine, Timeline } from "./portfolio";

export type IntervalUnit = "DAY" | "WEEK" | "MONTH" | "YEAR";

export type RepeatOn = "SAME_DAY" | "SAME_WEEKDAY" | "LAST_WEEKDAY";

export type SipPlan = {
  scheme_code: number;
  amount: string;
  interval_count: number;
  interval_unit: IntervalUnit;
  repeat_on: RepeatOn;
  start_date: string;
  end_date: string | null;
  installment_count: number | null;
};

export type PlannedDate = {
  sequence: number;
  date: string;
  selected: boolean;
  is_past: boolean;
  note: string | null;
  nav: string | null;
  nav_date: string | null;
  units: string | null;
  /** What the user typed instead of the plan's amount, the published NAV and the units. */
  own_amount?: string | null;
  own_nav?: string | null;
  own_units?: string | null;
};

export type ChosenDate = { sequence: number; date: string; selected: boolean; amount?: string; nav?: string; units?: string };

export type SipPreview = { frequency: string; dates: PlannedDate[]; first_nav_date: string | null; warning: string | null };

export type Sip = {
  id: number;
  scheme_code: number;
  scheme_name: string | null;
  amount: string;
  frequency: string;
  interval_count: number;
  interval_unit: IntervalUnit;
  repeat_on: RepeatOn;
  start_date: string;
  end_date: string | null;
  status: "ACTIVE" | "PAUSED" | "STOPPED" | "FINISHED";
  next_date: string | null;
  posted_count: number;
  scheduled_count: number;
  skipped_count: number;
  invested: string;
  units: string;
  value: string;
  /** The account it is paid from. */
  account_id: number | null;
  account_name: string | null;
};

export type Installment = {
  id: number;
  sequence: number;
  date: string;
  amount: string;
  status: "POSTED" | "SCHEDULED" | "WAITING" | "SKIPPED" | "FAILED";
  transaction_id: number | null;
  nav: string | null;
  nav_is_custom: boolean;
  units_are_custom: boolean;
  nav_date: string | null;
  units: string | null;
};

export type SipDetail = Sip & { installments: Installment[] };
export type SipChange = { amount?: string; end_date?: string | null; status?: "ACTIVE" | "PAUSED" | "STOPPED"; account_id?: number | null };
/** A null NAV or units goes back to the published figures. */
export type InstallmentValues = {
  amount?: string;
  nav?: string | null;
  units?: string | null;
  skipped?: boolean;
  /** The bank didn't pay it. */
  failed?: boolean;
};
export type InstallmentChange = InstallmentValues & { date?: string };

type SipFilter = { sip_id?: number; benchmark?: string[]; since?: string; until?: string };

export const sipsApi = {
  preview: (plan: SipPlan) => request<SipPreview>("/sips/preview", { method: "POST", body: plan }),
  create: (plan: SipPlan & { dates: ChosenDate[]; account_id: number | null }) => request<SipDetail>("/sips", { method: "POST", body: plan }),
  list: () => request<Sip[]>("/sips"),
  get: (id: string) => request<SipDetail>(`/sips/${id}`),
  change: (id: number, body: SipChange) => request<SipDetail>(`/sips/${id}`, { method: "PATCH", body }),
  changeInstallment: (id: number, installment: number, body: InstallmentChange) =>
    request<SipDetail>(`/sips/${id}/installments/${installment}`, { method: "PATCH", body }),
  changeInstallments: (id: number, body: InstallmentValues & { ids: number[] }) =>
    request<SipDetail>(`/sips/${id}/installments`, { method: "PATCH", body }),
  remove: (id: number, with_transactions: boolean) => request<void>(`/sips/${id}${toQuery({ with_transactions })}`, { method: "DELETE" }),
  timeline: (filter: SipFilter) => request<Timeline>(`/portfolio/sips/timeline${toQuery(filter)}`),
  lines: (filter: { since?: string; until?: string }) => request<HoldingLine[]>(`/portfolio/sips/timeline/by-holding${toQuery(filter)}`),
};
