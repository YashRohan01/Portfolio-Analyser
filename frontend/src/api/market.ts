/** What the pages of funds and of stocks have in common. */

export type PricePoint = { date: string; price: number };
export type PriceHistory = { points: PricePoint[]; change: number | null; yearly: number | null };

export type Period = "1D" | "1M" | "3M" | "6M" | "1Y" | "3Y" | "5Y" | "10Y" | "ALL";
export type Change = { period: Period; since: string; ratio: number; yearly: number | null };

export type Risk = {
  months: number;
  volatility: number;
  sharpe: number | null;
  sortino: number | null;
  deepest_fall: number;
  beta: number | null;
  alpha: number | null;
};

export type MarketDetail = {
  price: string | null;
  price_date: string | null;
  changes: Change[];
  year_high: string | null;
  year_low: string | null;
  risk: Risk | null;
  /** The index behind alpha, beta and `index_changes`. */
  compared_with: string | null;
  index_changes: Change[];
};

export type WhatIfInput = { amount: string; years: number; monthly: boolean };
export type WhatIf = { invested: string; value: string; since: string; yearly: number | null };
