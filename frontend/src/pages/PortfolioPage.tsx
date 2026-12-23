import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { CalendarSync, LayoutDashboard, List, Trophy, Wallet } from "lucide-react";
import { Link } from "react-router-dom";
import {
  type AssetType,
  type Holding,
  type Insights as InsightData,
  portfolioApi,
  type Summary,
  type UpcomingEvent,
} from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { Allocation } from "../components/Allocation";
import { Choose } from "../components/Choose";
import { Health } from "../components/Health";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingName, HoldingsTable, holdingKey } from "../components/HoldingsTable";
import { HoldingsPie } from "../components/HoldingsPie";
import { InsideFunds, Risk, riskSummary, Spread, spreadSummary } from "../components/Insights";
import { Page } from "../components/Layout";
import { usePages } from "../components/Pager";
import { Performance } from "../components/Performance";
import { Segments } from "../components/Segments";
import { SharePie } from "../components/SharePie";
import { CardSkeleton, DashboardSkeleton, Handoff } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Totals } from "../components/Totals";
import { EventDate, EventName, Upcoming } from "../components/Upcoming";
import { Empty, ErrorNote, Field, Fold, Title } from "../components/ui";
import { ASSET_NAMES } from "../lib/assets";
import { notices } from "../lib/due";
import { percent, rupees, share, signedRupees, tone } from "../lib/format";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";

type Tab = "overview" | "holdings" | "upcoming";

/** Everything about the investments. The money in the accounts is on the dashboard. */
export function PortfolioPage() {
  const [tab, setTab] = useKept<Tab>("tab", "overview");
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => portfolioApi.summary() });
  const holdings = useQuery({ queryKey: ["holdings", "largest"], queryFn: () => portfolioApi.holdings({}) });
  const upcoming = usePages(["upcoming"], portfolioApi.upcoming);
  const insights = useQuery({ queryKey: ["insights"], queryFn: portfolioApi.insights });
  const error = summary.error ?? holdings.error ?? upcoming.error;
  const urgent = upcoming.data ? notices(upcoming.data) : [];
  const open = (next: Tab) => {
    setTab(next);
    window.scrollTo(0, 0);
  };
  return (
    <Page title="My portfolio" lead="Every investment you hold, how it is doing and where your money is." actions={<AddTransaction />}>
      <ErrorNote error={error} />
      {urgent.length > 0 && tab === "overview" && (
        <p className="notice">
          {urgent.join(". ")}.{" "}
          <button type="button" className="text-button" onClick={() => setTab("upcoming")}>
            See them
          </button>
        </p>
      )}
      {!error && (
        <Handoff ready={!!summary.data && !!holdings.data} what="your portfolio" skeleton={<DashboardSkeleton />}>
          {() => (
            <>
              <Segments
                tabs
                label="Investments"
                value={tab}
                onChange={setTab}
                options={[
                  {
                    value: "overview",
                    label: (
                      <>
                        <LayoutDashboard size={16} aria-hidden />
                        Overview
                      </>
                    ),
                  },
                  {
                    value: "holdings",
                    label: (
                      <>
                        <List size={16} aria-hidden />
                        Holdings
                      </>
                    ),
                  },
                  {
                    value: "upcoming",
                    label: (
                      <>
                        <CalendarSync size={16} aria-hidden />
                        Upcoming
                        {!!upcoming.data?.total && <span className="count">{upcoming.data.total}</span>}
                      </>
                    ),
                  },
                ]}
              />
              {tab === "upcoming" && upcoming.data && <Upcoming events={upcoming.data.items} pager={upcoming.pager} />}
              {tab !== "upcoming" && !holdings.data!.held && (
                <Empty
                  icon={Wallet}
                  title="Start with one thing you own"
                  steps={[
                    "Press “Add transaction” at the top right and pick a mutual fund, stock, deposit or other asset.",
                    "Enter the date and the amount. Prices and interest are looked up for you, also for dates years ago.",
                    "Come back here to see what it is worth, where your money is and how it compares with an index.",
                  ]}
                >
                  <p>Investing every month? Set up a SIP instead, and all its past purchases are added at once.</p>
                  <Link to="/sips">Go to SIPs</Link>
                </Empty>
              )}
              {tab === "overview" && holdings.data!.held > 0 && (
                <Overview
                  summary={summary.data!}
                  largest={holdings.data!.items}
                  insights={insights}
                  coming={upcoming.data?.items ?? []}
                  onUpcoming={() => open("upcoming")}
                  onHoldings={() => open("holdings")}
                />
              )}
              {tab === "holdings" && holdings.data!.held > 0 && <Holdings summary={summary.data!} insights={insights.data} />}
            </>
          )}
        </Handoff>
      )}
    </Page>
  );
}

function Holdings({ summary, insights }: { summary: Summary; insights?: InsightData }) {
  const [kind, setKind] = useKept<AssetType | "">("kind", "");
  const held = Object.keys(summary.by_asset_type) as AssetType[];
  const kinds: { value: AssetType | ""; label: string }[] = [
    { value: "", label: "All" },
    ...held.map((value) => ({ value, label: ASSET_NAMES[value] ?? value })),
  ];
  return (
    <>
      {kinds.length > 2 && <Segments label="Kind of investment" options={kinds} value={kind} onChange={setKind} />}
      <section className="card">
        <HoldingsTable key={kind} detailed assetType={kind || undefined} />
      </section>
      <div className="split">
        <HoldingLines title="Value of each holding" />
        <Allocation />
      </div>
      {insights && <InsideFunds data={insights} />}
    </>
  );
}

type OverviewProps = {
  summary: Summary;
  largest: Holding[];
  insights: UseQueryResult<InsightData>;
  coming: UpcomingEvent[];
  onUpcoming: () => void;
  onHoldings: () => void;
};

const FEW = 5;

/** The money first, then what it is in and what comes next. The finer points are folded away with their main result. */
function Overview({ summary, largest, insights, coming, onUpcoming, onHoldings }: OverviewProps) {
  const [scope, setScope] = useKept("graph", "");
  const chosen = largest.find((item) => holdingKey(item) === scope);
  const kinds = Object.values(summary.by_asset_type).filter((totals) => Number(totals.value) > 0).length;
  return (
    <>
      <Totals totals={summary.total} note={`Across ${counted(summary.holding_count, "holding")}`} />
      <div className="split">
        <Performance
          title={chosen?.name ?? "Worth against invested"}
          valueName={chosen?.name ?? "Your portfolio"}
          assetType={chosen?.asset_type}
          refId={chosen?.ref}
          picker={
            <Field label="Show">
              {(field) => (
                <Choose
                  {...field}
                  value={chosen ? scope : ""}
                  choices={[
                    { value: "", label: "All holdings" },
                    ...largest.map((item) => ({ value: holdingKey(item), label: item.name })),
                  ]}
                  onChange={setScope}
                />
              )}
            </Field>
          }
        >
          {chosen && <Totals totals={chosen} inline />}
        </Performance>
        <HoldingsPie />
      </div>
      <div className="halves">
        <SharePie />
        <Allocation title="Where it is" start={kinds > 1 ? "asset_type" : "category"} ring />
      </div>
      <section className="card">
        <div className="section-head">
          <Title icon={Trophy}>Largest holdings</Title>
          <button type="button" className="text-button" onClick={onHoldings}>
            All holdings
          </button>
        </div>
        <Table
          size="medium"
          rows={largest.slice(0, FEW)}
          rowKey={holdingKey}
          columns={[
            {
              label: "Name",
              bare: true,
              cell: (item) => <HoldingName item={item} />,
            },
            { label: "Invested", kind: "number", cell: (item) => rupees(item.invested) },
            { label: "Worth", brief: "value", kind: "number", cell: (item) => rupees(item.value) },
            {
              label: "Gain",
              brief: "under",
              kind: "number",
              tone: (item) => tone(item.total_gain),
              cell: (item) => (
                <>
                  {signedRupees(item.total_gain)}
                  <span className={`sub ${tone(item.total_gain)}`}>{percent(item.gain_ratio)}</span>
                </>
              ),
            },
            { label: "Share", kind: "number", cell: (item) => share(item.share) },
          ]}
        />
      </section>
      <section className="card">
        <div className="section-head">
          <Title icon={CalendarSync}>Coming up</Title>
          {coming.length > 0 && (
            <button type="button" className="text-button" onClick={onUpcoming}>
              See all
            </button>
          )}
        </div>
        {coming.length ? (
          <ul className="coming">
            {coming.slice(0, FEW - 1).map((item) => (
              <li key={`${item.what}-${item.ref}`}>
                <div>
                  <EventName item={item} />
                </div>
                <div>
                  <EventDate item={item} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">Set up a SIP or add a deposit, and its next payments show up here.</p>
        )}
      </section>
      <ErrorNote error={insights.error} />
      {insights.isPending && <CardSkeleton rows={2} />}
      {insights.data && (
        <div className="halves folds">
          <Fold card title="How well it is spread" summary={spreadSummary(insights.data)} remember="spread">
            <Spread data={insights.data} />
          </Fold>
          <Fold card title="Health and risk" summary={riskSummary(insights.data)} remember="health">
            <Health health={insights.data.health} />
            <Risk data={insights.data} />
          </Fold>
        </div>
      )}
    </>
  );
}
