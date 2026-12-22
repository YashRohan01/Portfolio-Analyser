import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { CalendarSync, Wallet } from "lucide-react";
import { useRef, useState } from "react";
import { type Holding, type Insights as InsightData, portfolioApi, type Summary } from "../api/portfolio";
import { Allocation } from "../components/Allocation";
import { HoldingsTable, holdingKey } from "../components/HoldingsTable";
import { Health } from "../components/Health";
import { Insights } from "../components/Insights";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Segments } from "../components/Segments";
import { CardSkeleton, DashboardSkeleton, Handoff } from "../components/Skeleton";
import { Stats } from "../components/Stats";
import { Totals } from "../components/Totals";
import { AddTransaction } from "../components/AddTransaction";
import { usePages } from "../components/Pager";
import { Upcoming } from "../components/Upcoming";
import { Empty, ErrorNote } from "../components/ui";
import { notices } from "../lib/due";

/** How the investments do. The whole wealth, with accounts and loans, is on the first page. */
export function DashboardPage() {
  const [tab, setTab] = useState<"holdings" | "upcoming">("holdings");
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => portfolioApi.summary() });
  const holdings = useQuery({ queryKey: ["holdings", "largest"], queryFn: () => portfolioApi.holdings({}) });
  const upcoming = usePages(["upcoming"], portfolioApi.upcoming);
  const insights = useQuery({ queryKey: ["insights"], queryFn: portfolioApi.insights });
  const error = summary.error ?? holdings.error ?? upcoming.error;
  const ready = summary.data && holdings.data;
  const urgent = upcoming.data ? notices(upcoming.data) : [];

  return (
    <Page title="Investments" actions={<AddTransaction />}>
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
                <Empty title="Your portfolio is empty">
                  <p>Add a mutual fund, stock, deposit, gold or anything else you own, from any date.</p>
                </Empty>
              )}
              {tab === "holdings" && holdings.data!.held > 0 && (
                <Overview summary={summary.data!} largest={holdings.data!.items} insights={insights} />
              )}
            </>
          )}
        </Handoff>
      )}
    </Page>
  );
}

type OverviewProps = { summary: Summary; largest: Holding[]; insights: UseQueryResult<InsightData> };

function Overview({ summary, largest, insights }: OverviewProps) {
  const [chosen, setChosen] = useState<Holding | null>(null);
  const graph = useRef<HTMLDivElement>(null);
  const scope = chosen ? holdingKey(chosen) : "";
  const kinds = Object.values(summary.by_asset_type).filter((totals) => Number(totals.value) > 0).length;
  // The table can put any holding on the graph, also one that is not among the largest
  const options = !chosen || largest.some((item) => holdingKey(item) === scope) ? largest : [chosen, ...largest];
  return (
    <>
      <Stats summary={summary} />
      <div className="split" ref={graph}>
        <Performance
          title="Invested and current value"
          valueName={chosen?.name ?? "Your portfolio"}
          assetType={chosen?.asset_type}
          refId={chosen?.ref}
          picker={
            <select
              aria-label="Show on the graph"
              value={scope}
              onChange={(event) => setChosen(options.find((item) => holdingKey(item) === event.target.value) ?? null)}
            >
              <option value="">All holdings</option>
              {options.map((item) => (
                <option key={holdingKey(item)} value={holdingKey(item)}>
                  {item.name}
                </option>
              ))}
            </select>
          }
        >
          {chosen && <Totals totals={chosen} />}
        </Performance>
        <Allocation title="Asset allocation" start={kinds > 1 ? "asset_type" : "category"} ring />
      </div>
      <ErrorNote error={insights.error} />
      {insights.isPending && (
        <div className="split">
          <CardSkeleton rows={6} />
          <CardSkeleton rows={5} />
        </div>
      )}
      {insights.data && (
        <div className="split">
          <Insights data={insights.data} />
          <Health health={insights.data.health} />
        </div>
      )}
      <section className="card">
        <HoldingsTable
          detailed
          inspected={scope}
          onInspect={(item) => {
            setChosen(item);
            graph.current?.scrollIntoView();
          }}
        />
      </section>
    </>
  );
}
