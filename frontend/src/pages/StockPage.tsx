import { ChartColumn, ClipboardList, HandCoins, Layers, Split } from "lucide-react";
import { WithLogo } from "../components/Logo";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { type StockDetail, type StockHolding, stocksApi } from "../api/stocks";
import { AddTransaction } from "../components/AddTransaction";
import { monthName } from "../components/FundHoldings";
import { Credit } from "../components/Insights";
import { GoalsOf } from "../components/GoalStatus";
import { Page } from "../components/Layout";
import { OpenLots, Sales } from "../components/Lots";
import { Facts, Returns, Risk } from "../components/MarketFigures";
import { usePages } from "../components/Pager";
import { Performance } from "../components/Performance";
import { PriceGraph } from "../components/PriceGraph";
import { ReturnCalculator } from "../components/ReturnCalculator";
import { Segments } from "../components/Segments";
import { Handoff, useKnown } from "../components/Skeleton";
import { StockTransactions } from "../components/StockTransactions";
import { Table } from "../components/Table";
import { ErrorNote, Title } from "../components/ui";
import { STOCK } from "../lib/assets";
import { crore, decimal, longDate, percent, price, rupees, rupeesExact, share, signedRupees, tone, units } from "../lib/format";
import { dividendsOutline, fundamentalsOutline, fundsWithOutline, of, stockOutline, stockPositionOutline } from "../lib/outlines";

type Tab = "overview" | "results" | "funds" | "mine";
const CRORE = 1e7;

/** Any stock or ETF, held or not. */
export function StockPage() {
  const { symbol = "" } = useParams();
  return <Stock key={symbol} symbol={symbol} />;
}

function Stock({ symbol }: { symbol: string }) {
  const [params] = useSearchParams();
  const [tab, setTab] = useKept<Tab>("tab", params.get("tab") === "mine" ? "mine" : "overview");
  // Fails with "not found" when it isn't held, which is fine
  const mine = useQuery({ queryKey: ["stock", symbol], queryFn: () => stocksApi.holding(symbol), retry: false });
  const details = useQuery({
    queryKey: ["stock-details", symbol],
    queryFn: () => stocksApi.details(symbol),
    staleTime: 600_000,
    retry: false,
  });
  const found = details.data?.stock ?? mine.data;
  const isReady = !!found && !mine.isPending;
  const position = isReady ? (mine.data ?? null) : undefined;
  const positionOutline = of(stockPositionOutline, symbol);
  const held = useKnown(position, positionOutline);
  const outline = stockOutline(symbol);
  const known = useKnown(details.data, outline);
  if (details.error && !mine.isPending && !found) {
    return (
      <Page title={symbol}>
        <ErrorNote error={details.error} />
      </Page>
    );
  }
  const stock = found ?? known.stock;
  const isEtf = stock.kind === "ETF";
  const tabs = [
    { value: "overview", label: "Overview" },
    ...(isEtf
      ? []
      : [
          { value: "results", label: "Company results", short: "Results" },
          { value: "funds", label: "Funds that own it", short: "Funds" },
        ]),
    ...(held ? [{ value: "mine", label: "Your investment", short: "Yours" }] : []),
  ] as { value: Tab; label: string; short?: string }[];
  return (
    <Page
      title={stock.name}
      logo={{ name: stock.name, isin: details.data?.stock.isin }}
      waiting={!isReady && symbol}
      parent={held ? { to: "/stocks", label: "Stocks and ETFs" } : undefined}
      actions={<AddTransaction stock={stock} />}
    >
      <Handoff data={position} outline={positionOutline} what="the stock">
        {(position) => (
          <>
            {position && <Position data={position} />}
            {position && <GoalsOf assetType={STOCK} refId={symbol} />}
            {tabs.length > 1 && <Segments tabs label="Stock" options={tabs} value={tab} onChange={setTab} />}
            {tab === "overview" && (
              <>
                <ErrorNote error={details.error} />
                <Handoff data={details.data} outline={outline} error={details.error}>
                  {(data) => <Overview data={data} />}
                </Handoff>
              </>
            )}
            {tab === "results" && <Results symbol={symbol} />}
            {tab === "funds" && <Funds symbol={symbol} />}
            {tab === "mine" && position && <Mine data={position} />}
          </>
        )}
      </Handoff>
    </Page>
  );
}

function Position({ data }: { data: StockHolding }) {
  return (
    <dl className="stats">
      <div>
        <dt>Your shares are worth</dt>
        <dd>{rupees(data.value)}</dd>
        <dd>{counted(Number(data.units), "share")}</dd>
      </div>
      <div>
        <dt>Invested</dt>
        <dd>{rupees(data.invested)}</dd>
        <dd>{price(data.average_cost)} each, on average</dd>
      </div>
      <div>
        <dt>Gain on what you hold</dt>
        <dd className={tone(data.unrealised_gain)}>{signedRupees(data.unrealised_gain)}</dd>
        {Number(data.invested) > 0 && <dd>{percent(Number(data.unrealised_gain) / Number(data.invested))} of what you put in</dd>}
      </div>
      <div>
        <dt>Gain from sales</dt>
        <dd className={tone(data.realised_gain)}>{signedRupees(data.realised_gain)}</dd>
        {!!Number(data.dividend_total) && <dd>And {rupees(data.dividend_total)} in dividends</dd>}
      </div>
    </dl>
  );
}

function Overview({ data }: { data: StockDetail }) {
  const { stock } = data;
  const day = data.changes.find((item) => item.period === "1D");
  return (
    <>
      <div className="split">
        <PriceGraph
          title="Price history"
          name="Closing price"
          of={`stock-${stock.symbol}`}
          load={(period) => stocksApi.prices(stock.symbol, period)}
        />
        <section className="card">
          <Title icon={ClipboardList}>Key facts</Title>
          <Facts
            items={[
              {
                name: "Latest price",
                value: (
                  <>
                    {rupeesExact(data.price)} {day && <span className={tone(day.ratio)}>{percent(day.ratio)}</span>}
                  </>
                ),
                note: `Close of ${longDate(data.price_date)}`,
              },
              data.year_high !== null && {
                name: "Range in the last year",
                value: `${rupeesExact(data.year_low)} to ${rupeesExact(data.year_high)}`,
              },
              data.dividend_yield !== null && {
                name: "Dividend yield",
                value: share(data.dividend_yield),
                note: "Dividends of the last year at today's price",
              },
              stock.sector !== null && { name: "Industry", value: stock.sector },
              { name: "Symbol", value: <span className="code">{stock.symbol}</span>, note: stock.exchange },
            ]}
          />
          {stock.kind !== "ETF" && <Fundamentals symbol={stock.symbol} />}
        </section>
      </div>
      <div className="halves">
        <Returns data={data} name={stock.kind === "ETF" ? "This ETF" : "This stock"} />
        <Risk data={data} />
      </div>
      <ReturnCalculator of={`stock-${stock.symbol}`} load={(input) => stocksApi.whatIf(stock.symbol, input)} />
      <Events data={data} />
    </>
  );
}

const useFundamentals = (symbol: string) =>
  useQuery({
    queryKey: ["fundamentals", symbol],
    queryFn: () => stocksApi.fundamentals(symbol),
    staleTime: 3_600_000,
    retry: false,
  });

function Fundamentals({ symbol }: { symbol: string }) {
  const { data, error } = useFundamentals(symbol);
  return (
    <Handoff data={data} outline={of(fundamentalsOutline, symbol)} error={error}>
      {(data) => (
        <Facts
          items={[
            data.market_cap !== null && { name: "Company value", value: crore(data.market_cap / CRORE), note: "Market capitalisation" },
            data.price_to_earnings !== null && { name: "Price to earnings", value: decimal(data.price_to_earnings) },
            data.price_to_book !== null && { name: "Price to book", value: decimal(data.price_to_book) },
            data.earnings_per_share !== null && { name: "Earnings per share", value: `₹${decimal(data.earnings_per_share)}` },
            data.return_on_equity !== null && { name: "Return on equity", value: share(data.return_on_equity) },
            data.debt_to_equity !== null && { name: "Debt to equity", value: decimal(data.debt_to_equity) },
          ]}
        />
      )}
    </Handoff>
  );
}

function Results({ symbol }: { symbol: string }) {
  const results = useFundamentals(symbol);
  if (results.error && !results.data) return <ErrorNote error={results.error} />;
  const inCrore = (value: number | null) => crore(value === null ? null : value / CRORE);
  return (
    <section className="card">
      <Title icon={ChartColumn}>Results of the last years</Title>
      <Handoff data={results.data} outline={of(fundamentalsOutline, symbol)} what="its results">
        {({ years }) =>
          !years.length ? (
            <p className="hint">No results are published for this company.</p>
          ) : (
            <Table
              size="medium"
              rows={years}
              rowKey={(year) => year.ends}
              columns={[
                { label: "Year until", cell: (year) => longDate(year.ends), bare: true },
                { label: "Revenue", cell: (year) => inCrore(year.revenue), kind: "number" },
                {
                  label: "Profit",
                  cell: (year) => inCrore(year.profit),
                  kind: "number",
                  tone: (year) => ((year.profit ?? 0) < 0 ? "down" : ""),
                },
                {
                  label: "Profit margin",
                  cell: (year) => (year.revenue && year.profit !== null ? share(year.profit / year.revenue) : "–"),
                  kind: "number",
                },
                { label: "Owners' money", cell: (year) => inCrore(year.equity), kind: "number" },
                { label: "Debt", cell: (year) => inCrore(year.debt), kind: "number" },
              ]}
            />
          )
        }
      </Handoff>
    </section>
  );
}

function Funds({ symbol }: { symbol: string }) {
  const funds = usePages(["funds-with", symbol], (page) => stocksApi.funds(symbol, page), { staleTime: 600_000, retry: false });
  if (funds.error && !funds.data) return <ErrorNote error={funds.error} />;
  return (
    <Handoff data={funds.data} outline={of(fundsWithOutline, symbol)} what="the funds">
      {({ total, items, funds_checked: checked, credit, credit_url }) => (
        <section className="card">
          <div className="section-head">
            <Title icon={Layers}>Mutual funds that own it</Title>
            <span className="hint">
              {total} of the {checked} funds whose holdings are known
            </span>
          </div>
          {total === 0 && <p className="hint">None of them does. More funds are added in the daily update.</p>}
          {total > 0 && (
            <Table
              size="small"
              rows={items}
              rowKey={(item) => item.scheme_code}
              columns={[
                {
                  label: "Fund",
                  cell: (item) => (
                    <WithLogo name={item.name}>
                      <Link to={`/funds/${item.scheme_code}`}>{item.name}</Link>
                      <span className="sub">{monthName(item.month)}</span>
                    </WithLogo>
                  ),
                  bare: true,
                },
                { label: "Share of the fund", cell: (item) => `${units(item.weight)}%`, kind: "number" },
              ]}
            />
          )}
          {funds.pager}
          <p className="hint">
            <Credit name={credit.replace(/^Data: /, "")} url={credit_url} />
          </p>
        </section>
      )}
    </Handoff>
  );
}

function Events({ data }: { data: StockDetail }) {
  if (!data.dividends.length && !data.splits.length) return null;
  return (
    <section className="card">
      <Title icon={Split}>Dividends, splits and bonuses</Title>
      {data.splits.map((split) => (
        <p key={split.on}>
          On {longDate(split.on)} each share became {units(split.ratio)}. All prices here are in today's shares.
        </p>
      ))}
      {data.dividends.length > 0 && (
        <Table
          size="small"
          rows={data.dividends}
          rowKey={(item) => item.date}
          columns={[
            { label: "Ex-dividend date", cell: (item) => longDate(item.date), bare: true },
            { label: "Per share", cell: (item) => rupeesExact(item.price), kind: "code" },
          ]}
        />
      )}
    </section>
  );
}

function Mine({ data }: { data: StockHolding }) {
  const { symbol } = data;
  const [params] = useSearchParams(); // a link can lead to one transaction
  const dividends = usePages(["dividends", symbol], (page) => stocksApi.dividends(symbol, page));
  return (
    <>
      <Performance title="Growth of your investment" valueName="Your shares" assetType={STOCK} refId={symbol} />
      <OpenLots of={`stock-${symbol}`} load={(page) => stocksApi.lots(symbol, page)} unit="share" />
      <Sales of={`stock-${symbol}`} load={(page) => stocksApi.sales(symbol, page)} unit="share" />
      <ErrorNote error={dividends.error} />
      <Handoff data={dividends.data} outline={of(dividendsOutline, symbol)} error={dividends.error}>
        {({ items, total }) =>
          total > 0 && (
            <section className="card">
              <Title icon={HandCoins}>Dividends you received</Title>
              <Table
                size="small"
                rows={items}
                rowKey={(item) => item.on}
                columns={[
                  { label: "Ex-dividend date", cell: (item) => longDate(item.on), bare: true },
                  { label: "Per share", cell: (item) => price(item.per_share), kind: "code" },
                  { label: "Shares", cell: (item) => units(item.shares), kind: "code" },
                  { label: "Dividend", cell: (item) => rupeesExact(item.amount), kind: "number" },
                ]}
              />
              {dividends.pager}
              <p className="hint">Worked out before tax from the shares you held on each date.</p>
            </section>
          )
        }
      </Handoff>
      <StockTransactions symbol={symbol} marked={params.get("show") ?? undefined} />
    </>
  );
}
