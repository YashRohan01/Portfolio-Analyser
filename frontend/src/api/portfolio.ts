import { type Id, type Paged, type PageFilter, request, toQuery } from "./client";

export type AssetType = string;

export type Totals = {
  invested: string;
  value: string;
  unrealised_gain: string;
  realised_gain: string;
  income: string;
  total_gain: string;
  gain_ratio: string | null;
  yearly_return: number | null;
};

export type Summary = { total: Totals; by_asset_type: Record<AssetType, Totals>; holding_count: number };

export type Holding = {
  asset_type: AssetType;
  ref: string;
  name: string;
  category: string | null;
  /** The fund house, bank or company. */
  issuer: string | null;
  units: string | null;
  price: string | null;
  price_date: string | null;
  invested: string;
  value: string;
  realised_gain: string;
  income: string;
  total_gain: string;
  gain_ratio: string | null;
  yearly_return: number | null;
  share: string | null;
  is_open: boolean;
  /** All that was ever bought and sold, only for funds. Worth plus sold less bought is the gain. */
  traded?: { units_bought: string; bought: string; units_sold: string; sold: string } | null;
  /** The gain on what is held, over the last year. */
  trend: number[];
  /** Tells rows apart where `ref` can't, in a family. */
  key?: string;
  /** Who has how much of it, in a family. */
  holders?: { member_id: string; name: string; value: string }[];
};

export type Timeline = {
  points: { date: string; invested: number; value: number; benchmarks: Record<string, number> }[];
  period: {
    start: string;
    end: string;
    start_value: string;
    end_value: string;
    added: string;
    gain: string;
    gain_ratio: string | null;
  } | null;
  benchmarks: { key: string; name: string; available: boolean; value: string | null; yearly_return: number | null }[];
};

export type HoldingLine = {
  name: string;
  ref: string | null;
  asset_type: AssetType | null;
  points: { date: string; value: number | null }[];
};

/** One of several holdings in the same graph. */
export type ComparedHolding = {
  name: string;
  ref: string;
  asset_type: AssetType;
  /** `gain` is how much more it was worth than it cost, as a ratio. */
  points: { date: string; value: number | null; gain: number | null }[];
  /** Null when it was first bought after the period. */
  period: Timeline["period"];
};

export type OpenLot = {
  transaction_id: Id;
  bought_on: string;
  held_days: number;
  units_bought: string;
  units_left: string;
  buy_price: string;
  value: string;
  gain: string;
  gain_per_unit: string;
  share_of_gain: string | null;
  yearly_return: number | null;
};

export type Sale = {
  transaction_id: Id;
  sold_on: string;
  units: string;
  amount: string;
  gain: string;
  parts: {
    bought_on: string;
    held_days: number;
    units: string;
    buy_price: string;
    sell_price: string;
    gain: string;
    gain_per_unit: string;
    yearly_return: number | null;
  }[];
};

export type FundHolding = {
  scheme_code: number;
  scheme_name: string | null;
  units: string;
  invested: string;
  average_cost: string;
  price: string;
  price_date: string | null;
  value: string;
  unrealised_gain: string;
  realised_gain: string;
};

/** Only some of the holdings. Whatever is left out leaves nothing out. */
export type Chosen = { kind?: string[]; place?: string[]; state?: "open" | "closed" };

export type HoldingSort = "name" | "invested" | "value" | "total_gain" | "yearly_return" | "share";
export type HoldingFilter = PageFilter &
  Chosen & { asset_type?: AssetType; q?: string; category?: string; sort?: HoldingSort; ascending?: boolean };
export type HoldingPage = Paged<Holding> & { held: number; categories: string[] };

export type UpcomingEvent = {
  what: "SIP" | "INSTALMENT" | "INTEREST" | "MATURITY";
  /** The SIP or the investment. */
  ref: string;
  name: string;
  detail: string;
  on: string;
  amount: string | null;
  is_estimate: boolean;
};

export type Slice = { name: string; value: string; share: string };
export type AllocationGroup = "asset_type" | "category" | "issuer" | "holding";
export type TimelineFilter = Chosen & { asset_type?: AssetType; ref?: string; benchmark?: string[]; since?: string; until?: string };

export type MarketCap = { large: number; mid: number; small: number; other: number };

export type Insights = {
  funds: number;
  funds_known: number;
  month: string | null;
  company_count: number;
  effective_companies: number | null;
  companies: Slice[];
  sectors: Slice[];
  market_cap: MarketCap | null;
  overlap: { first: string; second: string; share: number } | null;
  risk: { volatility: number; deepest_fall: number; level: "LOW" | "MODERATE" | "HIGH" | "VERY_HIGH" } | null;
  compared_funds: number;
  lagging: { ref: string; name: string; yearly_return: number; benchmark: string; benchmark_return: number }[];
  health: { score: number; parts: { name: string; score: number; detail: string }[] } | null;
};

/** One part of the money, such as everything in large companies. */
export type Part = { name: string; value: string; invested: string; count: number };

/** The whole portfolio, with every fund replaced by what is inside it. */
export type Analysis = {
  value: string;
  invested: string;
  kinds: Part[];
  instruments: Part[];
  sizes: Part[];
  debt: Part[];
  indexes: Part[];
  funds: number;
  funds_known: number;
  month: string | null;
  credit: string;
  credit_url: string;
};

/** How one fund is doing. The changes of a day are null when nothing was held the day before. */
export type FundCheck = {
  ref: string;
  name: string;
  invested: string;
  value: string;
  day_change: string | null;
  day_change_ratio: string | null;
  yearly_return: number | null;
};

/** The mutual funds together, without anything else in the portfolio. */
export type FundAnalysis = {
  inside: Analysis;
  insights: Insights;
  funds: FundCheck[];
  overlaps: { first: string; second: string; share: number }[];
};

export type FundCosts = {
  funds: { ref: string; expense_ratio: number }[];
  fund_count: number;
  yearly_cost: string | null;
  expense_ratio: number | null;
};

/** What the diversity calculator looks at. Nothing at all means everything that is owned. */
export type DiversityFilter = {
  own?: "MUTUAL_FUND" | "STOCK" | "CHOSEN";
  /** Such as MUTUAL_FUND:122639, for `own: "CHOSEN"`. */
  holding?: string[];
  /** Any other fund with an amount in rupees, such as 122639:50000. */
  fund?: string[];
  equally?: true;
};

export type DiversityPart = {
  key: string;
  name: string;
  score: number;
  /** Its part of the whole score. */
  counts_for: number;
  detail: string;
  how: string;
  is_good: boolean;
};

export type Diversity = {
  score: number | null;
  parts: DiversityPart[];
  amount: string;
  items: {
    key: string;
    name: string;
    is_owned: boolean;
    amount: string;
    share: string;
    companies: number;
    only_here: number | null;
    is_known: boolean;
  }[];
  item_count: number;
  funds: number;
  funds_known: number;
  month: string | null;
  company_count: number;
  shared_count: number;
  shared_money: number | null;
  effective_companies: number | null;
  average_overlap: number | null;
  pairs: { first: { key: string; name: string }; second: { key: string; name: string }; share: number; companies: number }[];
  pair_count: number;
  largest: Slice[];
  kinds: Slice[];
  sizes: Slice[];
  industries: Slice[];
  credit: string;
  credit_url: string;
};

export type DiversityCompany = {
  name: string;
  isin: string | null;
  industry: string | null;
  amount: string;
  share: string;
  /** How much of it is the same in two investments. Over all stocks this adds up to the average overlap. */
  overlap: number;
  holders: { key: string; name: string; weight: number }[];
  holder_count: number;
};

export type InsideGroup = "equity" | "debt" | "other";

/** A share, bond or other thing the user owns, directly or through funds. */
export type Inside = {
  name: string;
  isin: string | null;
  symbol: string | null;
  detail: string | null;
  size: "Large" | "Mid" | "Small" | "Other" | null;
  value: string;
  invested: string;
  share: string;
  funds: number;
  direct: boolean;
};

export type OwnerFund = { scheme_code: number; name: string; weight: number; month: string; yours: string | null };
export type Owners = Paged<OwnerFund> & { mine: OwnerFund[]; funds_checked: number; credit: string; credit_url: string };

/** What there is of one fund, stock or ETF. All of it goes when the holding is deleted. */
export type HoldingContents = { purchases: number; sales: number; sips: number };

const fundAt = (scheme: string) => `/portfolio/mutual-funds/${scheme}`;
const stockAt = (symbol: string) => `/portfolio/stocks/${encodeURIComponent(symbol)}`;

export const portfolioApi = {
  insights: () => request<Insights>("/portfolio/insights"),
  summary: (asset_type?: AssetType) => request<Summary>(`/portfolio/summary${toQuery({ asset_type })}`),
  holdings: (filter: HoldingFilter) => request<HoldingPage>(`/portfolio/holdings${toQuery(filter)}`),
  upcoming: (page: PageFilter) => request<Paged<UpcomingEvent> & { soon: number; overdue: number }>(`/portfolio/upcoming${toQuery(page)}`),
  fund: (scheme: string) => request<FundHolding>(fundAt(scheme)),
  fundContents: (scheme: string) => request<HoldingContents>(`${fundAt(scheme)}/contents`),
  removeFund: (scheme: string) => request<void>(fundAt(scheme), { method: "DELETE" }),
  stockContents: (symbol: string) => request<HoldingContents>(`${stockAt(symbol)}/contents`),
  removeStock: (symbol: string) => request<void>(stockAt(symbol), { method: "DELETE" }),
  fundLots: (scheme: string, page: PageFilter) => request<Paged<OpenLot>>(`/portfolio/mutual-funds/${scheme}/lots${toQuery(page)}`),
  fundSales: (scheme: string, page: PageFilter) => request<Paged<Sale>>(`/portfolio/mutual-funds/${scheme}/sales${toQuery(page)}`),
  allocation: (filter: Chosen & { asset_type?: AssetType } = {}) =>
    request<Record<AllocationGroup, Slice[]>>(`/portfolio/allocation${toQuery(filter)}`),
  analysis: () => request<Analysis>("/portfolio/analysis"),
  fundAnalysis: () => request<FundAnalysis>("/portfolio/fund-analysis"),
  fundCosts: () => request<FundCosts>("/portfolio/fund-analysis/costs"),
  inside: (filter: PageFilter & { group: InsideGroup; q?: string; size?: string }) =>
    request<Paged<Inside> & { held: number }>(`/portfolio/analysis/inside${toQuery(filter)}`),
  owners: (isin: string, page: PageFilter) => request<Owners>(`/portfolio/analysis/inside/${isin}/funds${toQuery(page)}`),
  diversity: (filter: DiversityFilter) => request<Diversity>(`/portfolio/diversity${toQuery(filter)}`),
  diversityCompanies: (filter: DiversityFilter & PageFilter & { held: "all" | "shared" | "single"; sort: "amount" | "overlap" }) =>
    request<Paged<DiversityCompany>>(`/portfolio/diversity/companies${toQuery(filter)}`),
  timeline: (filter: TimelineFilter) => request<Timeline>(`/portfolio/timeline${toQuery(filter)}`),
  compare: (filter: { holding: string[]; since?: string; until?: string }) =>
    request<ComparedHolding[]>(`/portfolio/timeline/compare${toQuery(filter)}`),
  byHolding: (filter: { asset_type?: AssetType; since?: string; until?: string }) =>
    request<HoldingLine[]>(`/portfolio/timeline/by-holding${toQuery(filter)}`),
};
