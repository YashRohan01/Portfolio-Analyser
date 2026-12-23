import { type Paged, type PageFilter, request, toQuery } from "./client";
import type { MarketDetail, PriceHistory, WhatIf, WhatIfInput } from "./market";

export type Fund = {
  scheme_code: number;
  scheme_name: string | null;
  fund_house: string | null;
  category: string | null;
  plan_is_worked_out: boolean;
  latest_nav: string | null;
  latest_nav_date: string | null;
};

/** Weights are in percent of the fund. */
export type FundPortfolio = {
  month: string;
  assets: Record<string, number>;
  market_cap: Record<string, number>;
  source_url: string | null;
  credit: string;
  credit_url: string;
  holding_count: number;
  top_5: number;
  top_20: number;
  industries: { name: string; weight: number }[];
};

export type FundHoldingRow = {
  name: string;
  isin: string | null;
  industry: string | null;
  asset: string;
  weight: number;
  cap: string | null;
};

export type FundDetail = MarketDetail & { fund: Fund };

/** Empty where no open source has the figure. */
export type FundFacts = {
  size_crore: number | null;
  size_period: string | null;
  minimum: number | null;
  launched: string | null;
  expense_ratio: number | null;
};

export type RelatedFund = {
  scheme_code: number;
  scheme_name: string;
  latest_nav: string | null;
  size_crore: number | null;
  expense_ratio: number | null;
};

/** Every fund of one fund house, such as "Bandhan Mutual Fund". */
export type FundHouse = { name: string; count: number };

const at = (scheme: string) => `/mf/${scheme}`;

export const fundsApi = {
  /** Empty once the words mean one fund rather than the house. */
  houses: (q: string) => request<FundHouse[]>(`/mf/houses${toQuery({ q })}`),
  search: (q: string, page: PageFilter & { house?: string } = {}) => request<Paged<Fund>>(`/mf/search${toQuery({ q, ...page })}`),
  details: (scheme: string) => request<FundDetail>(`${at(scheme)}/details`),
  prices: (scheme: string, period: { since?: string; until?: string }) => request<PriceHistory>(`${at(scheme)}/prices${toQuery(period)}`),
  whatIf: (scheme: string, input: WhatIfInput) => request<WhatIf>(`${at(scheme)}/what-if${toQuery(input)}`),
  facts: (scheme: string) => request<FundFacts>(`${at(scheme)}/facts`),
  portfolio: (scheme: string) => request<FundPortfolio>(`${at(scheme)}/portfolio`),
  holdings: (scheme: string, page: PageFilter) => request<Paged<FundHoldingRow>>(`${at(scheme)}/holdings${toQuery(page)}`),
  plans: (scheme: string, page: PageFilter) => request<Paged<RelatedFund>>(`${at(scheme)}/plans${toQuery(page)}`),
  similar: (scheme: string, page: PageFilter) => request<Paged<RelatedFund>>(`${at(scheme)}/similar${toQuery(page)}`),
};
