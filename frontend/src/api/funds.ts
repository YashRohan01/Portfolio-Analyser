import { request, toQuery } from "./client";

export type Fund = {
  scheme_code: number;
  scheme_name: string | null;
  fund_house: string | null;
  category: string | null;
  plan_is_worked_out: boolean;
  latest_nav: string | null;
  latest_nav_date: string | null;
};

export type FundPortfolio = {
  month: string;
  assets: Record<string, number>;
  market_cap: Record<string, number>;
  source_url: string | null;
  credit: string;
  credit_url: string;
  holdings: { name: string; isin: string | null; industry: string | null; asset: string; weight: number; cap: string | null }[];
};

export const fundsApi = {
  search: (q: string) => request<Fund[]>(`/mf/search${toQuery({ q, limit: 50 })}`),
  get: (scheme: string) => request<Fund>(`/mf/${scheme}`),
  portfolio: (scheme: string) => request<FundPortfolio>(`/mf/${scheme}/portfolio`),
};
