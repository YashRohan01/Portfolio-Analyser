import { type UseQueryResult, useQuery } from "@tanstack/react-query";
import { CalendarSync, Wallet } from "lucide-react";
import { useRef, useState } from "react";
import { type Holding, type Insights as InsightData, portfolioApi, type Summary } from "../api/portfolio";
import { assetsApi } from "../api/assets";
import { sipsApi } from "../api/sips";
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
import { matured, Upcoming, upcomingEvents } from "../components/Upcoming";
import { Empty, ErrorNote } from "../components/ui";
import { soonSummary } from "../lib/due";

/** How the investments do. The whole wealth, with accounts and loans, is on the first page. */
export function DashboardPage() {
  const [tab, setTab] = useState<"holdings" | "upcoming">("holdings");
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => portfolioApi.summary() });
  const holdings = useQuery({ queryKey: ["holdings"], queryFn: () => portfolioApi.holdings() });
  const sips = useQuery({ queryKey: ["sips"], queryFn: sipsApi.list });
  const assets = useQuery({ queryKey: ["assets-upcoming"], queryFn: assetsApi.upcoming });
  const insights = useQuery({ queryKey: ["insights"], queryFn: portfolioApi.insights });
  const error = summary.error ?? holdings.error ?? sips.error ?? assets.error;
  const ready = summary.data && holdings.data;
  const upcoming = upcomingEvents(sips.data ?? [], assets.data ?? []);
  const notices = [matured(upcoming), soonSummary(upcoming.filter((item) => item.verb !== "Paid").map((item) => item.date))].filter(
    Boolean,
  );

  return (
    <Page title="Investments" actions={<AddTransaction />}>
      <ErrorNote error={error} />
      {notices.length > 0 && tab === "holdings" && (
        <p className="notice">
          {notices.join(". ")}.{" "}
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
                        {upcoming.length > 0 && <span className="count">{upcoming.length}</span>}
                      </>
                    ),
                  },
                ]}
              />
              {tab === "upcoming" && <Upcoming events={upcoming} />}
              {tab === "holdings" && !holdings.data!.length && (
                <Empty title="Your portfolio is empty">
                  <p>Add a mutual fund, stock, deposit, gold or anything else you own, from any date.</p>
                </Empty>
              )}
              {tab === "holdings" && holdings.data!.length > 0 && (
                <Overview summary={summary.data!} holdings={holdings.data!} insights={insights} />
              )}
            </>
          )}
        </Handoff>
      )}
    </Page>
  );
}

type OverviewProps = { summary: Summary; holdings: Holding[]; insights: UseQueryResult<InsightData> };

function Overview({ summary, holdings, insights }: OverviewProps) {
  const [scope, setScope] = useState("");
  const graph = useRef<HTMLDivElement>(null);
  const chosen = holdings.find((item) => holdingKey(item) === scope);
  const kinds = new Set(holdings.filter((item) => item.is_open).map((item) => item.asset_type));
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
            <select aria-label="Show on the graph" value={scope} onChange={(event) => setScope(event.target.value)}>
              <option value="">All holdings</option>
              {holdings.map((item) => (
                <option key={holdingKey(item)} value={holdingKey(item)}>
                  {item.name}
                </option>
              ))}
            </select>
          }
        >
          {chosen && <Totals totals={chosen} />}
        </Performance>
        <Allocation title="Asset allocation" start={kinds.size > 1 ? "asset_type" : "category"} ring />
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
          holdings={holdings}
          detailed
          inspected={scope}
          onInspect={(item) => {
            setScope(holdingKey(item));
            graph.current?.scrollIntoView();
          }}
        />
      </section>
    </>
  );
}
