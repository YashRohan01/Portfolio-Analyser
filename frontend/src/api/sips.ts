import { type Id, type Paged, type PageFilter, request, toQuery } from "./client";
import type { PriceAt } from "./stocks";
import type { HoldingLine, Timeline } from "./portfolio";
import type { Later } from "./recurring";
import type { SaleIn, TradeIn, TradeTotals } from "./trades";
import type { SpokenChange } from "./voice";

export type IntervalUnit = "DAY" | "WEEK" | "MONTH" | "YEAR";

export type RepeatOn = "SAME_DAY" | "SAME_WEEKDAY" | "LAST_WEEKDAY";

/** A fund by its scheme code, or a stock or ETF by its symbol. */
export type SipPlan = ({ scheme_code: number } | { symbol: string }) & {
  /** One of these: the same money or the same number of units each time. */
  amount: string | null;
  quantity: string | null;
  /** Which price of the day, for a stock or ETF. */
  price_at?: PriceAt;
  price_time?: string | null;
  /** In percent, for a fund bought by a SIP that began before August 2009. */
  entry_load?: string | null;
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
  /** What is left of the amount after stamp duty, for a fund. */
  own_invested?: string | null;
  own_nav?: string | null;
  own_units?: string | null;
};

export type NewSchedule = { next_date: string; interval_count: number; interval_unit: IntervalUnit; repeat_on: RepeatOn };

/** A purchase outside the schedule. */
export type AddedDate = { date: string; amount?: string; invested?: string; nav?: string; units?: string };
export type ChangedDate = AddedDate & { sequence: number; selected: boolean };

/** One page of the purchases up to today, newest first. `selected` also counts the later ones. */
export type SipPreview = Paged<PlannedDate> & {
  frequency: string;
  /** Where the plan starts. */
  first: PlannedDate;
  /** The first one after today. */
  next_date: string | null;
  /** A whole number for a stock or ETF, also when a fraction was typed. */
  quantity: string | null;
  selected: number;
  selected_past: number;
  /** Paid for the selected past ones. */
  past_amount: string;
  /** What is left of that after stamp duty. */
  past_invested: string;
  last_past_date: string | null;
  last_date: string;
  /** The past dates next to this page: `before` is older, `after` is newer. */
  before: string | null;
  after: string | null;
  first_nav_date: string | null;
  warning: string | null;
};

/** What is sent for a new SIP: the plan, and what differs from its own schedule. */
export type NewSip = SipPlan & { changed: ChangedDate[]; added: AddedDate[]; sales: SaleIn[] };

/** Where the things somebody told belong in the plan. `after` is a place in the plan, or -1. */
export type ToldDates = {
  changed: { planned: PlannedDate; row: PlannedDate }[];
  added: (PlannedDate & { after: number })[];
  sales: { date: string; amount: string | null; units: string | null; everything: boolean; after: number }[];
  /** What didn't fit the plan, in words. */
  missed: string[];
};

export type SipKind = "FUND" | "STOCK" | "ETF";

export type Sip = {
  id: Id;
  kind: SipKind;
  name: string | null;
  scheme_code: number | null;
  symbol: string | null;
  /** Bought each time. Then the amount is an estimate at the latest price. */
  quantity: string | null;
  amount: string;
  /** The amount no longer buys a whole share. */
  warning: string | null;
  price_at: PriceAt;
  price_time: string | null;
  /** In percent. Null for a SIP without one. */
  entry_load: string | null;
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
  account_id: Id | null;
  account_name: string | null;
};

export type Installment = {
  id: Id;
  sequence: number;
  date: string;
  amount: string;
  status: "POSTED" | "SCHEDULED" | "WAITING" | "SKIPPED" | "FAILED";
  /** Without the stamp duty. Null for a stock or ETF, or while it isn't known. */
  invested: string | null;
  invested_is_custom: boolean;
  transaction_id: Id | null;
  nav: string | null;
  nav_is_custom: boolean;
  units_are_custom: boolean;
  nav_date: string | null;
  units: string | null;
  /** All the user had of it at the end of that day. Only for a purchase that was made. */
  held_units: string | null;
  /** The amount isn't known until the price is. */
  is_estimate: boolean;
};

/** With what the user has of the fund, stock or ETF in total, also from outside this SIP. */
export type SipDetail = Sip & {
  held_units: string;
  /** Paid for the units that are held. */
  average_price: string | null;
  price: string | null;
  price_date: string | null;
  next_purchase: Installment | null;
  /** Upcoming ones the user left out before that, which can be brought back. */
  skipped_before: Installment[];
};

/** `before` and `after` are the dates next to this page, `first` and `last` those of the whole SIP. */
export type InstallmentPage = Paged<Installment> & {
  before: string | null;
  after: string | null;
  first: string | null;
  last: string | null;
};
export type SipChange = {
  amount?: string;
  quantity?: string;
  /** How often it buys from the next purchase on. */
  schedule?: NewSchedule;
  /** It can be in the past. */
  end_date?: string | null;
  /** Also delete the purchases made after the new end. */
  remove_later?: boolean;
  status?: "ACTIVE" | "PAUSED" | "STOPPED";
  account_id?: Id | null;
  /** Past purchases without a typed price follow it too. */
  price_at?: PriceAt;
  price_time?: string | null;
  /** Past purchases follow it too, except where a price or units were typed. */
  entry_load?: string;
};
/** A null NAV, units or invested amount is worked out again. */
export type InstallmentValues = {
  amount?: string;
  invested?: string | null;
  nav?: string | null;
  units?: string | null;
  skipped?: boolean;
  /** The bank didn't pay it. */
  failed?: boolean;
};
export type InstallmentChange = InstallmentValues & { date?: string };

type SipFilter = { sip_id?: Id; kind?: SipKind; benchmark?: string[]; since?: string; until?: string };

export const sipsApi = {
  preview: (plan: SipPlan, offset = 0) => request<SipPreview>(`/sips/preview${toQuery({ offset })}`, { method: "POST", body: plan }),
  told: (body: { plan: SipPlan; changes: SpokenChange[]; trades: TradeIn[] }) =>
    request<ToldDates>("/sips/preview/told", { method: "POST", body }),
  /** What is invested and held once it is created. */
  totals: (body: NewSip) => request<TradeTotals>("/sips/totals", { method: "POST", body }),
  create: (plan: NewSip & { account_id: Id | null; voice_request_id?: Id }) => request<Sip>("/sips", { method: "POST", body: plan }),
  list: (page: PageFilter & { kind?: SipKind }) => request<Paged<Sip> & { any_bought: boolean }>(`/sips${toQuery(page)}`),
  get: (id: string) => request<SipDetail>(`/sips/${id}`),
  change: (id: Id, body: SipChange) => request<Sip>(`/sips/${id}`, { method: "PATCH", body }),
  later: (id: Id, day: string) => request<Later>(`/sips/${id}/after${toQuery({ day })}`),
  /** Those up to today, newest first. */
  purchases: (id: Id, page: PageFilter) => request<InstallmentPage>(`/sips/${id}/installments${toQuery(page)}`),
  addInstallment: (id: Id, body: AddedDate) => request<Sip>(`/sips/${id}/installments`, { method: "POST", body }),
  changeInstallment: (id: Id, installment: Id, body: InstallmentChange) =>
    request<Sip>(`/sips/${id}/installments/${installment}`, { method: "PATCH", body }),
  changeInstallments: (id: Id, body: InstallmentValues & { ids: Id[] }) =>
    request<Sip>(`/sips/${id}/installments`, { method: "PATCH", body }),
  remove: (id: Id, with_transactions: boolean) => request<void>(`/sips/${id}${toQuery({ with_transactions })}`, { method: "DELETE" }),
  timeline: (filter: SipFilter) => request<Timeline>(`/portfolio/sips/timeline${toQuery(filter)}`),
  lines: (filter: { kind?: SipKind; since?: string; until?: string }) =>
    request<HoldingLine[]>(`/portfolio/sips/timeline/by-holding${toQuery(filter)}`),
};
