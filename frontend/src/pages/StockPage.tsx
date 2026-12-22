import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { stocksApi, type StockHolding } from "../api/stocks";
import { AddTransaction } from "../components/AddTransaction";
import { Page } from "../components/Layout";
import { OpenLots, Sales } from "../components/Lots";
import { Performance } from "../components/Performance";
import { StockTransactions } from "../components/StockTransactions";
import { PageSkeleton } from "../components/Skeleton";
import { Table } from "../components/Table";
import { ErrorNote } from "../components/ui";
import { STOCK } from "../lib/assets";
import { longDate, price, rupees, rupeesExact, signedRupees, tone, units } from "../lib/format";

export function StockPage() {
  const { symbol = "" } = useParams();
  const stock = useQuery({ queryKey: ["stock", symbol], queryFn: () => stocksApi.holding(symbol) });
  if (!stock.data) {
    return (
      <Page title={symbol} parent={{ to: "/stocks", label: "Stocks and ETFs" }}>
        {stock.error ? <ErrorNote error={stock.error} /> : <PageSkeleton />}
      </Page>
    );
  }
  const data = stock.data;
  return (
    <Page title={data.name} parent={{ to: "/stocks", label: "Stocks and ETFs" }} actions={<AddTransaction stock={data} />}>
      <section className="card">
        <dl className="totals">
          <div>
            <dt>Invested</dt>
            <dd>{rupees(data.invested)}</dd>
          </div>
          <div>
            <dt>Worth</dt>
            <dd>{rupees(data.value)}</dd>
          </div>
          <div>
            <dt>Gain on what you hold</dt>
            <dd className={tone(data.unrealised_gain)}>{signedRupees(data.unrealised_gain)}</dd>
          </div>
          <div>
            <dt>Gain from sales</dt>
            <dd className={tone(data.realised_gain)}>{signedRupees(data.realised_gain)}</dd>
          </div>
          <div>
            <dt>Dividends</dt>
            <dd className={tone(data.dividend_total)}>{signedRupees(data.dividend_total)}</dd>
          </div>
        </dl>
        <p className="hint">
          {data.symbol} on {data.exchange}. {units(data.units)} shares at an average cost of {price(data.average_cost)}. It closed at{" "}
          {price(data.price)} on {longDate(data.price_date)}.
        </p>
      </section>
      <Performance
        title={data.kind === "ETF" ? "Growth of this ETF" : "Growth of this stock"}
        valueName="Your shares"
        assetType={STOCK}
        refId={data.symbol}
      />
      <OpenLots lots={data.open_lots} unit="share" />
      <Sales sales={data.sales} unit="share" />
      <Dividends data={data} />
      <StockTransactions symbol={data.symbol} />
    </Page>
  );
}

function Dividends({ data }: { data: StockHolding }) {
  if (!data.dividends.length && !data.splits.length) return null;
  return (
    <section className="card">
      <h2>Dividends, splits and bonuses</h2>
      {data.splits.map((split) => (
        <p key={split.on}>
          On {longDate(split.on)} each share became {units(split.ratio)}. Counts and prices above are in today's shares.
        </p>
      ))}
      {data.dividends.length > 0 && (
        <Table
          size="small"
          rows={data.dividends}
          rowKey={(item) => item.on}
          columns={[
            { label: "Ex-dividend date", cell: (item) => longDate(item.on), bare: true },
            { label: "Per share", cell: (item) => price(item.per_share), kind: "code" },
            { label: "Shares", cell: (item) => units(item.shares), kind: "code" },
            { label: "Dividend", cell: (item) => rupeesExact(item.amount), kind: "number" },
          ]}
        />
      )}
      {data.dividends.length > 0 && <p className="hint">Worked out before tax from the shares you held on each date.</p>}
    </section>
  );
}
