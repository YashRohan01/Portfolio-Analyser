import { ArrowLeftRight, ClipboardList } from "lucide-react";
import { useKept } from "../lib/place";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { type FundDetail, type FundFacts, fundsApi } from "../api/funds";
import { type FundHolding, portfolioApi } from "../api/portfolio";
import { transactionsApi } from "../api/transactions";
import { AddTransaction } from "../components/AddTransaction";
import { FundHoldings } from "../components/FundHoldings";
import { GoalsOf } from "../components/GoalStatus";
import { Page } from "../components/Layout";
import { OpenLots, Sales } from "../components/Lots";
import { Facts, Returns, Risk } from "../components/MarketFigures";
import { usePages } from "../components/Pager";
import { Performance } from "../components/Performance";
import { PriceGraph } from "../components/PriceGraph";
import { RelatedFunds } from "../components/RelatedFunds";
import { ReturnCalculator } from "../components/ReturnCalculator";
import { Segments } from "../components/Segments";
import { Handoff, Unknown, useKnown } from "../components/Skeleton";
import { TransactionsTable } from "../components/TransactionsTable";
import { ErrorNote, Title } from "../components/ui";
import { MUTUAL_FUND } from "../lib/assets";
import { crore, longDate, percent, price, rupees, signedRupees, tone, units } from "../lib/format";
import { factsOutline, fundOutline, fundPositionOutline, of, transactionsOutline } from "../lib/outlines";

type Tab = "overview" | "inside" | "similar" | "mine";

/** Any fund, held or not. */
export function FundPage() {
  const { scheme = "" } = useParams();
  return <Fund key={scheme} scheme={scheme} />;
}

function Fund({ scheme }: { scheme: string }) {
  const [tab, setTab] = useKept<Tab>("tab", "overview");
  // Fails with "not found" when the fund isn't held, which is fine
  const mine = useQuery({ queryKey: ["fund", scheme], queryFn: () => portfolioApi.fund(scheme), retry: false });
  const details = useQuery({
    queryKey: ["fund-details", scheme],
    queryFn: () => fundsApi.details(scheme),
    staleTime: 600_000,
    retry: false,
  });
  const fund = details.data?.fund ?? mine.data;
  const isReady = !!fund && !mine.isPending;
  const position = isReady ? (mine.data ?? null) : undefined;
  const positionOutline = of(fundPositionOutline, scheme);
  const held = useKnown(position, positionOutline);
  const outline = fundOutline(scheme);
  const known = useKnown(details.data, outline);
  if (details.error && !mine.isPending && !fund) {
    return (
      <Page title="Fund">
        <ErrorNote error={details.error} />
      </Page>
    );
  }
  const { scheme_name: name } = fund ?? known.fund;
  const tabs = [
    { value: "overview", label: "Overview" },
    { value: "inside", label: "What it holds" },
    { value: "similar", label: "Similar funds" },
    ...(held ? [{ value: "mine", label: "Your investment" }] : []),
  ] as { value: Tab; label: string }[];
  return (
    <Page
      title={name ?? "Fund"}
      logo={{ name: known.fund.fund_house ?? name ?? "Fund" }}
      waiting={!isReady && "Fund"}
      parent={held ? { to: "/funds", label: "Mutual funds" } : undefined}
      actions={<AddTransaction fund={fund ?? known.fund} />}
    >
      <Handoff data={position} outline={positionOutline} what="the fund">
        {(position) => (
          <>
            {position && <Position data={position} />}
            {position && <GoalsOf assetType={MUTUAL_FUND} refId={scheme} />}
            <Segments tabs label="Fund" options={tabs} value={tab} onChange={setTab} />
            {tab === "overview" && (
              <>
                <ErrorNote error={details.error} />
                <Handoff data={details.data} outline={outline} error={details.error}>
                  {(data) => <Overview scheme={scheme} data={data} />}
                </Handoff>
              </>
            )}
            {tab === "inside" && <FundHoldings scheme={scheme} />}
            {tab === "similar" && (
              <>
                <RelatedFunds
                  title="Other plans of this fund"
                  of={scheme}
                  load={(page) => fundsApi.plans(scheme, page)}
                  none="This fund has no other plans."
                />
                <RelatedFunds
                  title="Funds of the same kind"
                  of={scheme}
                  load={(page) => fundsApi.similar(scheme, page)}
                  none="No other fund of this kind is known."
                />
              </>
            )}
            {tab === "mine" && position && <Mine scheme={scheme} />}
          </>
        )}
      </Handoff>
    </Page>
  );
}

function Position({ data }: { data: FundHolding }) {
  return (
    <dl className="stats">
      <div>
        <dt>Your holding is worth</dt>
        <dd>{rupees(data.value)}</dd>
        <dd>{units(data.units)} units</dd>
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
      </div>
    </dl>
  );
}

const NO_FACTS: Partial<FundFacts> = {};

function Overview({ scheme, data }: { scheme: string; data: FundDetail }) {
  const facts = useQuery({ queryKey: ["fund-facts", scheme], queryFn: () => fundsApi.facts(scheme), staleTime: 3_600_000, retry: false });
  const known = useKnown(facts.data, of(factsOutline, scheme));
  const waiting = !facts.data;
  const day = data.changes.find((item) => item.period === "1D");
  const { size_crore: size, size_period, minimum, launched, expense_ratio: expense } = facts.error ? NO_FACTS : known;
  return (
    <>
      <div className="split">
        <PriceGraph title="Price history" name="NAV" of={`fund-${scheme}`} load={(period) => fundsApi.prices(scheme, period)} />
        <section className="card">
          <Title icon={ClipboardList}>Key facts</Title>
          <Facts
            items={[
              {
                name: "Latest NAV",
                value: (
                  <>
                    ₹{price(data.price)} {day && <span className={tone(day.ratio)}>{percent(day.ratio)}</span>}
                  </>
                ),
                note: longDate(data.price_date),
              },
              data.year_high !== null && {
                name: "Range in the last year",
                value: `₹${price(data.year_low)} to ₹${price(data.year_high)}`,
              },
              data.fund.category !== null && { name: "Kind", value: data.fund.category.replace(/^.* - /, "") },
              data.fund.fund_house !== null && { name: "Fund house", value: data.fund.fund_house },
              size != null && {
                name: "Fund size",
                value: <Unknown waiting={waiting}>{crore(size)}</Unknown>,
                note: size_period && <Unknown waiting={waiting}>Average for {size_period}</Unknown>,
              },
              expense != null && {
                name: "Expense ratio",
                value: <Unknown waiting={waiting}>{expense}% a year</Unknown>,
                note: "Already taken out of the NAV",
              },
              minimum != null && { name: "Smallest amount", value: <Unknown waiting={waiting}>{rupees(minimum)}</Unknown> },
              launched != null && { name: "Launched", value: <Unknown waiting={waiting}>{longDate(launched)}</Unknown> },
              { name: "Scheme code", value: <span className="code">{data.fund.scheme_code}</span> },
            ]}
          />
          <ErrorNote error={facts.error} />
        </section>
      </div>
      <div className="halves">
        <Returns data={data} name="This fund" />
        <Risk data={data} />
      </div>
      <ReturnCalculator of={`fund-${scheme}`} load={(input) => fundsApi.whatIf(scheme, input)} />
    </>
  );
}

function Mine({ scheme }: { scheme: string }) {
  const transactions = usePages(["transactions", "fund", scheme], (page) => transactionsApi.list({ scheme_code: scheme, ...page }));
  return (
    <>
      <Performance title="Growth of your investment" valueName="This fund" assetType={MUTUAL_FUND} refId={scheme} />
      <OpenLots of={`fund-${scheme}`} load={(page) => portfolioApi.fundLots(scheme, page)} />
      <Sales of={`fund-${scheme}`} load={(page) => portfolioApi.fundSales(scheme, page)} />
      <ErrorNote error={transactions.error} />
      <Handoff data={transactions.data} outline={of(transactionsOutline, scheme)} error={transactions.error}>
        {({ items }) => (
          <section className="card">
            <Title icon={ArrowLeftRight}>Transactions</Title>
            <TransactionsTable items={items} showFund={false} />
            {transactions.pager}
          </section>
        )}
      </Handoff>
    </>
  );
}
