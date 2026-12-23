import { useQuery } from "@tanstack/react-query";
import { type Fund, type FundHouse, fundsApi } from "../api/funds";
import { type Holding, portfolioApi } from "../api/portfolio";
import { type Stock, stocksApi } from "../api/stocks";
import { ASSET_NAMES, holdingLink } from "./assets";

export type Found = { to: string; title: string; sub: string; /** Whose logo it gets. */ logo: { name: string; isin?: string | null } };

export const resultsLink = (query: string) => `/search?q=${encodeURIComponent(query)}`;

export const houseLink = (house: string) => `/search?house=${encodeURIComponent(house)}`;

/** "Bandhan Mutual Fund" is called Bandhan AMC here, to tell it apart from a fund. */
export const houseName = (house: string) => `${house.replace(/ mutual fund$/i, "")} AMC`;

export const foundHouse = ({ name, count }: FundHouse): Found => ({
  to: houseLink(name),
  title: houseName(name),
  sub: count === 1 ? "Its only fund" : `All ${count} funds`,
  logo: { name },
});

/** `stocks` are the matches from the exchange, which know more about a company than the holding does. */
export const foundHolding = (item: Holding, stocks: Stock[] = []): Found => ({
  to: holdingLink(item.asset_type, item.ref) ?? "/portfolio",
  title: item.name,
  sub: item.category ?? ASSET_NAMES[item.asset_type] ?? item.asset_type,
  logo: { name: item.issuer ?? item.name, isin: stocks.find((stock) => stock.symbol === item.ref)?.isin },
});
export const foundFund = (fund: Fund): Found => ({
  to: `/funds/${fund.scheme_code}`,
  title: fund.scheme_name ?? `Scheme ${fund.scheme_code}`,
  sub: fund.fund_house ?? "Mutual fund",
  logo: { name: fund.fund_house ?? fund.scheme_name ?? "Fund" },
});
export const foundStock = (stock: Stock): Found => ({
  to: `/stocks/${encodeURIComponent(stock.symbol)}`,
  title: stock.name,
  sub: [stock.kind === "ETF" ? "ETF" : "Stock", stock.symbol, stock.sector].filter(Boolean).join(", "),
  logo: { name: stock.name, isin: stock.isin },
});

const KEEP = { staleTime: 600_000, retry: false };

/** The first few matches of every kind. Each one may fail or be slow without holding up the others. */
export function useFound(query: string, limit: number, enabled: boolean) {
  const page = { q: query, limit };
  const mine = useQuery({ queryKey: ["find", "mine", page], queryFn: () => portfolioApi.holdings(page), enabled });
  const funds = useQuery({ queryKey: ["find", "funds", page], queryFn: () => fundsApi.search(query, { limit }), enabled, ...KEEP });
  const stocks = useQuery({ queryKey: ["stock-search", query], queryFn: () => stocksApi.search(query), enabled, ...KEEP });
  const houses = useQuery({ queryKey: ["find", "houses", query], queryFn: () => fundsApi.houses(query), enabled, ...KEEP });
  const held = (mine.data?.items ?? []).map((item) => foundHolding(item, stocks.data));
  const links = new Set(held.map((item) => item.to));
  const isNew = (item: Found) => !links.has(item.to);
  const groups = [
    { name: "Fund house", items: (houses.data ?? []).map(foundHouse) },
    { name: "You hold", items: held },
    { name: "Mutual funds", items: (funds.data?.items ?? []).map(foundFund).filter(isNew) },
    { name: "Stocks and ETFs", items: (stocks.data ?? []).map(foundStock).filter(isNew).slice(0, limit) },
  ].filter((group) => group.items.length > 0);
  return {
    groups,
    searching: houses.isFetching || mine.isFetching || funds.isFetching || stocks.isFetching,
    error: mine.error ?? funds.error ?? stocks.error,
  };
}
