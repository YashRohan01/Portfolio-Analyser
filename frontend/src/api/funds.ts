import { request, toQuery } from "./client";

export type Fund = {
  scheme_code: number;
  scheme_name: string | null;
  fund_house: string | null;
  category: string | null;
  latest_nav: string | null;
  latest_nav_date: string | null;
};

export const fundsApi = {
  search: (q: string) => request<Fund[]>(`/mf/search${toQuery({ q })}`),
};
