import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { CalendarClock, CalendarSync, LayoutDashboard, List, Wallet } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { type AssetType, type Holding, type Insights as InsightData, portfolioApi, type Summary } from "../api/portfolio";
import { AddSip } from "../components/AddSip";
import { AddTransaction } from "../components/AddTransaction";
import { Allocation } from "../components/Allocation";
import { ChooseMany } from "../components/Choose";
import { ComparedHoldings, MOST_COMPARED } from "../components/ComparedHoldings";
import { Health } from "../components/Health";
import { WithoutGoal } from "../components/GoalStatus";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable, holdingKey } from "../components/HoldingsTable";
import { HoldingsPie } from "../components/HoldingsPie";
import { InsideFunds, Risk, riskSummary, Spread, spreadSummary } from "../components/Insights";
import { Page } from "../components/Layout";
import { usePages } from "../components/Pager";
import { Performance } from "../components/Performance";
import { Segments } from "../components/Segments";
import { SharePie } from "../components/SharePie";
import { SipList } from "../components/SipList";
import { Handoff, Unknown, useKnown } from "../components/Skeleton";
import { Totals } from "../components/Totals";
import { EventDate, EventName, Upcoming } from "../components/Upcoming";
import { Empty, ErrorNote, Field, Fold, Title } from "../components/ui";
import { ASSET_NAMES } from "../lib/assets";
import { notices } from "../lib/due";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { holdingsOutline, insightsOutline, of, summaryOutline, together, upcomingOutline } from "../lib/outlines";

const TABS = ["overview", "holdings", "sips", "upcoming"] as const;
type Tab = (typeof TABS)[number];

const LARGEST = of(holdingsOutline, "largest");
const EVERYTHING = together({ summary: summaryOutline(), holdings: LARGEST });

/** Everything about the investments. The money in the accounts is on the dashboard. */
export function PortfolioPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useKept<Tab>("tab", TABS.find((name) => name === params.get("tab")) ?? "overview");
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => portfolioApi.summary() });
  const holdings = useQuery({ queryKey: ["holdings", "largest"], queryFn: () => portfolioApi.holdings({}) });
  const upcoming = usePages(["upcoming"], portfolioApi.upcoming);
  const insights = useQuery({ queryKey: ["insights"], queryFn: portfolioApi.insights });
  const error = summary.error ?? holdings.error ?? upcoming.error;
  const everything = useMemo(
    () => (summary.data && holdings.data ? { summary: summary.data, holdings: holdings.data } : undefined),
    [summary.data, holdings.data],
  );
  const coming = useKnown(upcoming.data, upcomingOutline);
  const open = (next: Tab) => {
    setTab(next);
    window.scrollTo(0, 0);
  };
  return (
    <Page
      title="My portfolio"
      lead="Every investment you hold, how it is doing and where your money is."
      actions={tab === "sips" ? <AddSip /> : <AddTransaction />}
    >
      <ErrorNote error={error} />
      {!error && (
        <Handoff data={everything} outline={EVERYTHING} what="your portfolio">
          {({ summary, holdings }) => (
            <>
              <div className="tab-line">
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
                      value: "sips",
                      label: (
                        <>
                          <CalendarSync size={16} aria-hidden />
                          SIPs
                        </>
                      ),
                    },
                    {
                      value: "upcoming",
                      label: (
                        <>
                          <CalendarClock size={16} aria-hidden />
                          Upcoming
                          {coming.total > 0 && (
                            <span className="count">
                              <Unknown waiting={!upcoming.data}>{coming.total}</Unknown>
                            </span>
                          )}
                        </>
                      ),
                    },
                  ]}
                />
                <Handoff data={upcoming.data} outline={upcomingOutline}>
                  {(coming) => {
                    const urgent = notices(coming);
                    return (
                      urgent.length > 0 && (
                        <p className="notice">
                          {urgent.join(". ")}. {/* It keeps its place on every tab, so nothing below it moves */}
                          <button
                            type="button"
                            className="text-button"
                            style={tab === "upcoming" ? { visibility: "hidden" } : undefined}
                            onClick={() => open("upcoming")}
                          >
                            See them
                          </button>
                        </p>
                      )
                    );
                  }}
                </Handoff>
              </div>
              {tab === "sips" && <SipList />}
              {tab === "upcoming" && (
                <Handoff data={upcoming.data} outline={upcomingOutline}>
                  {({ items }) => <Upcoming events={items} pager={upcoming.pager} />}
                </Handoff>
              )}
              {(tab === "overview" || tab === "holdings") && !holdings.held && (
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
                  <button type="button" className="text-button" onClick={() => open("sips")}>
                    Go to SIPs
                  </button>
                </Empty>
              )}
              {tab === "overview" && holdings.held > 0 && (
                <Overview
                  summary={summary}
                  holdings={holdings.items}
                  insights={insights}
                  upcoming={upcoming.data}
                  onUpcoming={() => open("upcoming")}
                />
              )}
              {tab === "holdings" && holdings.held > 0 && <Holdings summary={summary} insights={insights} />}
            </>
          )}
        </Handoff>
      )}
    </Page>
  );
}

function Holdings({ summary, insights }: { summary: Summary; insights: UseQueryResult<InsightData> }) {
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
      <Handoff data={insights.data} outline={insightsOutline} error={insights.error}>
        {(insights) => insights.companies.length > 0 && <InsideFunds data={insights} />}
      </Handoff>
    </>
  );
}

type OverviewProps = {
  summary: Summary;
  holdings: Holding[];
  insights: UseQueryResult<InsightData>;
  upcoming: ReturnType<typeof upcomingOutline.make> | undefined;
  onUpcoming: () => void;
};

const FEW = 4;

/** The money first, then what it is in and what comes next. The finer points are folded away with their main result. */
function Overview({ summary, holdings, insights, upcoming, onUpcoming }: OverviewProps) {
  const [picked, setPicked] = useKept<string[]>("graph", []);
  const { total: coming } = useKnown(upcoming, upcomingOutline);
  const shown = picked.flatMap((key) => holdings.find((item) => holdingKey(item) === key) ?? []);
  const chosen = shown.length === 1 ? shown[0] : undefined;
  const several = shown.length > 1 ? shown.map(holdingKey) : null;
  const kinds = Object.values(summary.by_asset_type).filter((totals) => Number(totals.value) > 0).length;
  return (
    <>
      <Totals totals={summary.total} note={`Across ${counted(summary.holding_count, "holding")}`} />
      <WithoutGoal />
      <div className="split">
        <Performance
          title={several ? "Holdings compared" : (chosen?.name ?? "Worth against invested")}
          valueName={chosen?.name ?? "Your portfolio"}
          assetType={chosen?.asset_type}
          refId={chosen?.ref}
          instead={several ? (period) => <ComparedHoldings holdings={several} period={period} /> : undefined}
          picker={
            <Field label="Show">
              {(field) => (
                <ChooseMany
                  {...field}
                  all="All holdings"
                  values={shown.map(holdingKey)}
                  choices={holdings.map((item) => ({ value: holdingKey(item), label: item.name }))}
                  onChange={setPicked}
                  most={MOST_COMPARED}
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
          <Title icon={CalendarClock}>Coming up</Title>
          {coming > 0 && (
            <button type="button" className="text-button" onClick={onUpcoming}>
              See all
            </button>
          )}
        </div>
        <Handoff data={upcoming} outline={upcomingOutline}>
          {({ items }) =>
            items.length ? (
              <ul className="coming">
                {items.slice(0, FEW).map((item) => (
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
            )
          }
        </Handoff>
      </section>
      <ErrorNote error={insights.error} />
      <Handoff data={insights.data} outline={insightsOutline} error={insights.error}>
        {(insights) => (
          <div className="halves folds">
            <Fold card title="How well it is spread" summary={spreadSummary(insights)} remember="spread">
              <Spread data={insights} />
            </Fold>
            <Fold card title="Health and risk" summary={riskSummary(insights)} remember="health">
              <Health health={insights.health} />
              <Risk data={insights} />
            </Fold>
          </div>
        )}
      </Handoff>
    </>
  );
}
