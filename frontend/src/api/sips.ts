import { request, toQuery } from "./client";
import type { HoldingLine, Timeline } from "./portfolio";

export type IntervalUnit = "DAY" | "WEEK" | "MONTH" | "YEAR";

export type SipPlan = {
  scheme_code: number;
  amount: string;
  interval_count: number;
  interval_unit: IntervalUnit;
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
};

export type SipPreview = { frequency: string; dates: PlannedDate[]; first_nav_date: string | null; warning: string | null };

export type Sip = {
  id: number;
  scheme_code: number;
  scheme_name: string | null;
  amount: string;
  frequency: string;
  interval_count: number;
  interval_unit: IntervalUnit;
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
};

export type Installment = {
  id: number;
  sequence: number;
  date: string;
  amount: string;
  status: "POSTED" | "SCHEDULED" | "WAITING" | "SKIPPED";
  transaction_id: number | null;
  nav: string | null;
  nav_date: string | null;
  units: string | null;
};

export type SipDetail = Sip & { installments: Installment[] };
export type SipChange = { amount?: string; end_date?: string | null; status?: "ACTIVE" | "PAUSED" | "STOPPED" };
export type InstallmentChange = { date?: string; amount?: string; skipped?: boolean };

type SipFilter = { sip_id?: number; benchmark?: string[]; since?: string };

export const sipsApi = {
  preview: (plan: SipPlan) => request<SipPreview>("/sips/preview", { method: "POST", body: plan }),
  create: (plan: SipPlan & { dates: { sequence: number; date: string; selected: boolean }[] }) =>
    request<SipDetail>("/sips", { method: "POST", body: plan }),
  list: () => request<Sip[]>("/sips"),
  get: (id: string) => request<SipDetail>(`/sips/${id}`),
  change: (id: number, body: SipChange) => request<SipDetail>(`/sips/${id}`, { method: "PATCH", body }),
  changeInstallment: (id: number, installment: number, body: InstallmentChange) =>
    request<SipDetail>(`/sips/${id}/installments/${installment}`, { method: "PATCH", body }),
  remove: (id: number, with_transactions: boolean) =>
    request<void>(`/sips/${id}${toQuery({ with_transactions })}`, { method: "DELETE" }),
  timeline: (filter: SipFilter) => request<Timeline>(`/portfolio/sips/timeline${toQuery(filter)}`),
  lines: (filter: { since?: string }) => request<HoldingLine[]>(`/portfolio/sips/timeline/by-holding${toQuery(filter)}`),
};
