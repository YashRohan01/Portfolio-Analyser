import { ArrowLeftRight, ClipboardList } from "lucide-react";
import { useKept } from "../lib/place";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { type FundDetail, fundsApi } from "../api/funds";
import { type FundHolding, portfolioApi } from "../api/portfolio";
import { transactionsApi } from "../api/transactions";
import { AddTransaction } from "../components/AddTransaction";
import { FundHoldings } from "../components/FundHoldings";
import { Page } from "../components/Layout";
import { OpenLots, Sales } from "../components/Lots";
import { Facts, Returns, Risk } from "../components/MarketFigures";
import { usePages } from "../components/Pager";
import { Performance } from "../components/Performance";
import { PriceGraph } from "../components/PriceGraph";
import { RelatedFunds } from "../components/RelatedFunds";
import { ReturnCalculator } from "../components/ReturnCalculator";
import { Segments } from "../components/Segments";
import { PageSkeleton } from "../components/Skeleton";
import { TransactionsTable } from "../components/TransactionsTable";
import { ErrorNote, Title } from "../components/ui";
import { MUTUAL_FUND } from "../lib/assets";
import { crore, longDate, percent, price, rupees, signedRupees, tone, units } from "../lib/format";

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
  const parent = mine.data ? { to: "/portfolio", label: "My portfolio" } : undefined;
  if (!fund || mine.isPending)
    return <Page title="Fund">{details.error && !mine.isPending ? <ErrorNote error={details.error} /> : <PageSkeleton />}</Page>;
  const tabs = [
    { value: "overview", label: "Overview" },
    { value: "inside", label: "What it holds" },
    { value: "similar", label: "Similar funds" },
    ...(mine.data ? [{ value: "mine", label: "Your investment" }] : []),
  ] as { value: Tab; label: string }[];
  return (
    <Page title={fund.scheme_name ?? "Fund"} parent={parent} actions={<AddTransaction fund={fund} />}>
      {mine.data && <Position data={mine.data} />}
      <Segments tabs label="Fund" options={tabs} value={tab} onChange={setTab} />
      {tab === "overview" && (
        <>
          <ErrorNote error={details.error} />
          {!details.data && !details.error && <PageSkeleton />}
          {details.data && <Overview scheme={scheme} data={details.data} />}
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
      {tab === "mine" && mine.data && <Mine scheme={scheme} />}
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

function Overview({ scheme, data }: { scheme: string; data: FundDetail }) {
  const facts = useQuery({ queryKey: ["fund-facts", scheme], queryFn: () => fundsApi.facts(scheme), staleTime: 3_600_000, retry: false });
  const day = data.changes.find((item) => item.period === "1D");
  const { size_crore: size, size_period, minimum, launched, expense_ratio: expense } = facts.data ?? {};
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
              size != null && { name: "Fund size", value: crore(size), note: size_period && `Average for ${size_period}` },
              expense != null && { name: "Expense ratio", value: `${expense}% a year`, note: "Already taken out of the NAV" },
              minimum != null && { name: "Smallest amount", value: rupees(minimum) },
              launched != null && { name: "Launched", value: longDate(launched) },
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
      {transactions.data && (
        <section className="card">
          <Title icon={ArrowLeftRight}>Transactions</Title>
          <TransactionsTable items={transactions.data.items} showFund={false} />
          {transactions.pager}
        </section>
      )}
    </>
  );
}
