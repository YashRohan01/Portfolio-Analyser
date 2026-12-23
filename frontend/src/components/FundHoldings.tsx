import { ChartPie, Factory, Layers, Target } from "lucide-react";
import { WithLogo } from "./Logo";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../api/client";
import { type FundPortfolio, fundsApi } from "../api/funds";
import type { Slice } from "../api/portfolio";
import { share, units } from "../lib/format";
import { ShareBars } from "./Allocation";
import { Donut } from "./Donut";
import { Credit } from "./Insights";
import { Facts } from "./MarketFigures";
import { FundSharePie } from "./SharePie";
import { usePages } from "./Pager";
import { fundHoldingsOutline, fundPortfolioOutline, of } from "../lib/outlines";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { ErrorNote, Title } from "./ui";

/** "2026-11" as "November 2026". */
export const monthName = (month: string) => {
  const [year, number] = month.split("-").map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
};

const NAMES: Record<string, string> = {
  equityIndia: "Indian shares",
  equityAbroad: "Foreign shares",
  debt: "Bonds and debt",
  moneyMarket: "Money market",
  cash: "Cash",
  gold: "Gold",
  silver: "Silver",
  reit: "Property and infrastructure trusts",
  arbitrage: "Arbitrage",
  fundUnits: "Other funds",
  other: "Everything else",
  others: "Not classed",
};

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** Percentages of the fund as slices, largest first. A borrowed or hedged part is below zero and can't be drawn. */
const toSlices = (parts: [string, number][]): Slice[] =>
  parts
    .filter(([, weight]) => weight > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([name, weight]) => ({ name: NAMES[name] ?? capital(name), value: String(weight), share: String(weight / 100) }));

/** How one fund is spread and everything it holds, from the list its fund house publishes each month. */
export function FundHoldings({ scheme }: { scheme: string }) {
  const inside = useQuery({
    queryKey: ["fund-portfolio", scheme],
    queryFn: () => fundsApi.portfolio(scheme),
    staleTime: 3_600_000,
    retry: false,
  });
  if (inside.error instanceof ApiError && inside.error.status === 404)
    return (
      <section className="card">
        <Title icon={Layers}>What this fund holds</Title>
        <p className="hint">No list of holdings is published for this fund.</p>
      </section>
    );
  if (inside.error && !inside.data) return <ErrorNote error={inside.error} />;
  return (
    <Handoff data={inside.data} outline={of(fundPortfolioOutline, scheme)} what="its holdings">
      {(data) => <Inside scheme={scheme} data={data} />}
    </Handoff>
  );
}

function Inside({ scheme, data }: { scheme: string; data: FundPortfolio }) {
  const rows = usePages(["fund-holdings", scheme], (page) => fundsApi.holdings(scheme, page), { staleTime: 3_600_000 });
  const assets = toSlices(Object.entries(data.assets));
  const caps = toSlices(Object.entries(data.market_cap));
  const industries = toSlices(data.industries.map((item) => [item.name, item.weight]));
  return (
    <>
      <div className="thirds">
        {assets.length > 0 && <Spread title="Kinds of investment" slices={assets} />}
        {caps.length > 0 && <Spread title="Company size" slices={caps} />}
        <FundSharePie scheme={scheme} />
      </div>
      <div className="split">
        <section className="card">
          <div className="section-head">
            <Title icon={Layers}>What this fund holds</Title>
            <span className="hint">
              {data.holding_count} holdings, {monthName(data.month)}
            </span>
          </div>
          <ErrorNote error={rows.error} />
          <Handoff data={rows.data} outline={of(fundHoldingsOutline, scheme)} error={rows.error}>
            {({ items }) => (
              <>
                <Table
                  size="small"
                  rows={items.map((item, index) => ({ ...item, index }))}
                  rowKey={(item) => item.index}
                  columns={[
                    {
                      label: "Name",
                      cell: (item) => (
                        <WithLogo name={item.name} isin={item.isin}>
                          {item.name}
                          <span className="sub">{item.industry ?? item.asset}</span>
                        </WithLogo>
                      ),
                      bare: true,
                    },
                    { label: "Company size", brief: "under", cell: (item) => (item.cap ? capital(item.cap) : "–") },
                    { label: "Share of the fund", brief: "value", cell: (item) => `${units(item.weight)}%`, kind: "number" },
                  ]}
                />
                {rows.pager}
              </>
            )}
          </Handoff>
          <p className="hint">
            <Credit name={data.credit.replace(/^Data: /, "")} url={data.credit_url} />
          </p>
        </section>
        <div className="column">
          <section className="card">
            <Title icon={Target}>Concentration</Title>
            <Facts
              items={[
                { name: "Top 5 holdings", value: share(data.top_5 / 100) },
                { name: "Top 20 holdings", value: share(data.top_20 / 100) },
              ]}
            />
          </section>
          {industries.length > 0 && (
            <section className="card">
              <Title icon={Factory}>Industries</Title>
              <ShareBars slices={industries.slice(0, 12)} amounts={false} />
              {industries.length > 12 && <p className="hint">And {industries.length - 12} smaller ones.</p>}
            </section>
          )}
        </div>
      </div>
    </>
  );
}

function Spread({ title, slices }: { title: string; slices: Slice[] }) {
  return (
    <section className="card">
      <Title icon={ChartPie}>{title}</Title>
      <Donut
        slices={slices}
        label={title}
        middle={
          <>
            <strong>{share(slices[0].share)}</strong>
            <span className="sub">{slices[0].name}</span>
          </>
        }
      />
    </section>
  );
}
