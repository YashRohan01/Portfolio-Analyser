import { request, toQuery } from "./client";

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
};

export type Timeline = {
  points: { date: string; invested: number; value: number; benchmarks: Record<string, number> }[];
  benchmarks: { key: string; name: string; available: boolean; value: string | null; yearly_return: number | null }[];
};

export type HoldingLine = {
  name: string;
  ref: string | null;
  asset_type: AssetType | null;
  points: { date: string; value: number | null }[];
};

export type OpenLot = {
  transaction_id: number;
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
  transaction_id: number;
  sold_on: string;
  units: string;
  amount: string;
  average_cost_gain: string;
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
  open_lots: OpenLot[];
  sales: Sale[];
};

export type Slice = { name: string; value: string; share: string };
export type AllocationGroup = "asset_type" | "category" | "issuer" | "holding";
export type TimelineFilter = { asset_type?: AssetType; ref?: string; benchmark?: string[]; since?: string };

export const portfolioApi = {
  summary: (asset_type?: AssetType) => request<Summary>(`/portfolio/summary${toQuery({ asset_type })}`),
  holdings: (asset_type?: AssetType) => request<Holding[]>(`/portfolio/holdings${toQuery({ asset_type })}`),
  fund: (scheme: string) => request<FundHolding>(`/portfolio/mutual-funds/${scheme}`),
  allocation: (group: AllocationGroup) => request<{ slices: Slice[] }>(`/portfolio/allocation${toQuery({ group })}`),
  timeline: (filter: TimelineFilter) => request<Timeline>(`/portfolio/timeline${toQuery(filter)}`),
  byHolding: (filter: { asset_type?: AssetType; since?: string }) =>
    request<HoldingLine[]>(`/portfolio/timeline/by-holding${toQuery(filter)}`),
};
