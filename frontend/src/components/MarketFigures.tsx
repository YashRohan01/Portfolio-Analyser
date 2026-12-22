import { Title } from "./ui";
import { ShieldAlert, TrendingUp } from "lucide-react";
import type { ReactNode } from "react";
import type { MarketDetail, Period } from "../api/market";
import { decimal, percent, share, tone } from "../lib/format";
import { Table } from "./Table";

export type FactRow = { name: string; value: ReactNode; note?: ReactNode };

/** Names and values side by side. Anything unknown is left out by the caller. */
export function Facts({ items }: { items: (FactRow | false | null | undefined)[] }) {
  return (
    <dl className="facts">
      {items.map(
        (item) =>
          item && (
            <div key={item.name}>
              <dt>{item.name}</dt>
              <dd>
                {item.value}
                {item.note && <span className="sub">{item.note}</span>}
              </dd>
            </div>
          ),
      )}
    </dl>
  );
}

const NAMES: Record<Period, string> = {
  "1D": "1 day",
  "1M": "1 month",
  "3M": "3 months",
  "6M": "6 months",
  "1Y": "1 year",
  "3Y": "3 years",
  "5Y": "5 years",
  "10Y": "10 years",
  ALL: "Since the first price",
};

/** Returns over the usual periods, beside the index they are compared with. */
export function Returns({ data, name }: { data: MarketDetail; name: string }) {
  if (!data.changes.length) return null;
  const rows = data.changes.map((mine) => {
    const index = mine.period === "ALL" ? undefined : data.index_changes.find((item) => item.period === mine.period);
    const isYearly = mine.yearly !== null && mine.period !== "1Y";
    return {
      period: mine.period,
      isYearly,
      mine: isYearly ? mine.yearly : mine.ratio,
      index: index && (isYearly ? index.yearly : index.ratio),
    };
  });
  const compared = data.compared_with !== null && rows.some((row) => row.index != null);
  return (
    <section className="card">
      <Title icon={TrendingUp}>Returns</Title>
      <Table
        size="small"
        rows={rows}
        rowKey={(row) => row.period}
        columns={[
          {
            label: "Period",
            cell: (row) => (
              <>
                {NAMES[row.period]}
                {row.isYearly && <span className="sub">a year</span>}
              </>
            ),
            bare: true,
          },
          { label: name, cell: (row) => percent(row.mine), kind: "number", tone: (row) => tone(row.mine) },
          compared && { label: data.compared_with!, cell: (row) => percent(row.index), kind: "number" },
        ]}
      />
    </section>
  );
}

/** How bumpy the ride was, with what each figure means. */
export function Risk({ data }: { data: MarketDetail }) {
  const { risk, compared_with: index } = data;
  return (
    <section className="card">
      <Title icon={ShieldAlert}>Risk</Title>
      {!risk && <p className="hint">Needs at least two years of prices.</p>}
      {risk && (
        <>
          <Facts
            items={[
              { name: "Yearly swings", value: share(risk.volatility), note: "Standard deviation. Lower is steadier" },
              { name: "Deepest fall", value: share(risk.deepest_fall), note: "From a high to the next low" },
              risk.sharpe !== null && { name: "Sharpe ratio", value: decimal(risk.sharpe), note: "Extra return for each unit of risk" },
              risk.sortino !== null && { name: "Sortino ratio", value: decimal(risk.sortino), note: "The same, counting only falls" },
              risk.beta !== null && { name: "Beta", value: decimal(risk.beta), note: `Above 1 it moves more than the ${index}` },
              risk.alpha !== null && {
                name: "Alpha",
                value: <span className={tone(risk.alpha)}>{percent(risk.alpha)}</span>,
                note: `A year beyond what its beta explains`,
              },
            ]}
          />
          <p className="hint">
            Worked out from the monthly returns of the last {risk.months} months, with 6.5% a year as the risk-free rate.
          </p>
        </>
      )}
    </section>
  );
}
