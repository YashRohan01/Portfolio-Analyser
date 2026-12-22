import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { CalendarSync, Wallet } from "lucide-react";
import { Link } from "react-router-dom";
import { type Holding, type Insights as InsightData, portfolioApi, type Summary, type UpcomingEvent } from "../api/portfolio";
import { Allocation } from "../components/Allocation";
import { HoldingName, holdingKey } from "../components/HoldingsTable";
import { Health } from "../components/Health";
import { HoldingsPie } from "../components/HoldingsPie";
import { Risk, riskSummary, Spread, spreadSummary } from "../components/Insights";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Segments } from "../components/Segments";
import { CardSkeleton, DashboardSkeleton, Handoff } from "../components/Skeleton";
import { SpendingGlance } from "../components/SpendingGlance";
import { Table } from "../components/Table";
import { Totals } from "../components/Totals";
import { AddTransaction } from "../components/AddTransaction";
import { usePages } from "../components/Pager";
import { EventDate, EventName, Upcoming } from "../components/Upcoming";
import { Empty, ErrorNote, Field, Fold } from "../components/ui";
import { percent, rupees, share, signedRupees, tone } from "../lib/format";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { notices } from "../lib/due";

/** How the investments do. The whole wealth, with accounts and loans, is on the first page. */
export function DashboardPage() {
  const [tab, setTab] = useKept<"holdings" | "upcoming">("tab", "holdings");
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => portfolioApi.summary() });
  const holdings = useQuery({ queryKey: ["holdings", "largest"], queryFn: () => portfolioApi.holdings({}) });
  const upcoming = usePages(["upcoming"], portfolioApi.upcoming);
  const insights = useQuery({ queryKey: ["insights"], queryFn: portfolioApi.insights });
  const error = summary.error ?? holdings.error ?? upcoming.error;
  const ready = summary.data && holdings.data;
  const urgent = upcoming.data ? notices(upcoming.data) : [];

  return (
    <Page title="Dashboard" lead="How your investments are doing, and what you spend." actions={<AddTransaction />}>
      <ErrorNote error={error} />
      {urgent.length > 0 && tab === "holdings" && (
        <p className="notice">
          {urgent.join(". ")}.{" "}
          <button type="button" className="text-button" onClick={() => setTab("upcoming")}>
            See them
          </button>
        </p>
      )}
      {!error && (
        <Handoff ready={!!ready} what="your portfolio" skeleton={<DashboardSkeleton />}>
          {() => (
            <>
              <Segments
                tabs
                label="Investments"
                value={tab}
                onChange={setTab}
                options={[
                  {
                    value: "holdings",
                    label: (
                      <>
                        <Wallet size={16} aria-hidden />
                        Overview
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
              {tab === "holdings" && !holdings.data!.held && (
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
              {tab === "holdings" && holdings.data!.held > 0 && (
                <Overview
                  summary={summary.data!}
                  largest={holdings.data!.items}
                  insights={insights}
                  coming={upcoming.data?.items ?? []}
                  onUpcoming={() => {
                    setTab("upcoming");
                    window.scrollTo(0, 0);
                  }}
                />
              )}
            </>
          )}
        </Handoff>
      )}
    </Page>
  );
}

type OverviewProps = {
  summary: Summary;
  largest: Holding[];
  insights: UseQueryResult<InsightData>;
  coming: UpcomingEvent[];
  onUpcoming: () => void;
};

const FEW = 5;

/** The money first, then what it is in and what comes next. The finer points are folded away with their main result. */
function Overview({ summary, largest, insights, coming, onUpcoming }: OverviewProps) {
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
                <select {...field} value={chosen ? scope : ""} onChange={(event) => setScope(event.target.value)}>
                  <option value="">All holdings</option>
                  {largest.map((item) => (
                    <option key={holdingKey(item)} value={holdingKey(item)}>
                      {item.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          }
        >
          {chosen && <Totals totals={chosen} inline />}
        </Performance>
        <HoldingsPie />
      </div>
      <SpendingGlance />
      <section className="card">
        <div className="section-head">
          <h2>Largest holdings</h2>
          <Link to="/portfolio">My portfolio</Link>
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
            { label: "Worth", kind: "number", cell: (item) => rupees(item.value) },
            {
              label: "Gain",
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
      <div className="halves">
        <section className="card">
          <div className="section-head">
            <h2>Coming up</h2>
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
        <Allocation title="Where it is" start={kinds > 1 ? "asset_type" : "category"} ring />
      </div>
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
