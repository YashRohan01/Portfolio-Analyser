import { useQuery } from "@tanstack/react-query";
import { CalendarSync, Wallet } from "lucide-react";
import { useState } from "react";
import { portfolioApi } from "../api/portfolio";
import { sipsApi } from "../api/sips";
import { HoldingsTable, holdingKey } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Totals } from "../components/Totals";
import { AddTransaction } from "../components/AddTransaction";
import { Upcoming, upcomingSips } from "../components/Upcoming";
import { Empty, ErrorNote, Loading } from "../components/ui";
import { soonSummary } from "../lib/due";

export function DashboardPage() {
  const [tab, setTab] = useState<"holdings" | "upcoming">("holdings");
  const [scope, setScope] = useState("");
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => portfolioApi.summary() });
  const holdings = useQuery({ queryKey: ["holdings"], queryFn: () => portfolioApi.holdings() });
  const sips = useQuery({ queryKey: ["sips"], queryFn: sipsApi.list });
  const error = summary.error ?? holdings.error ?? sips.error;
  const ready = summary.data && holdings.data;
  const upcoming = upcomingSips(sips.data ?? []);
  const soon = soonSummary(upcoming.map((sip) => sip.next_date));
  const chosen = holdings.data?.find((item) => holdingKey(item) === scope);

  return (
    <Page title="Dashboard" actions={<AddTransaction />}>
      <ErrorNote error={error} />
      {soon && tab === "holdings" && (
        <p className="notice">
          {soon}.{" "}
          <button type="button" className="text-button" onClick={() => setTab("upcoming")}>
            See them
          </button>
        </p>
      )}
      {!ready && !error && <Loading what="your portfolio" />}
      {ready && (
        <div className="segments tabs" role="tablist" aria-label="Dashboard">
          <button type="button" role="tab" aria-selected={tab === "holdings"} onClick={() => setTab("holdings")}>
            <Wallet size={16} aria-hidden />
            Holdings
          </button>
          <button type="button" role="tab" aria-selected={tab === "upcoming"} onClick={() => setTab("upcoming")}>
            <CalendarSync size={16} aria-hidden />
            Upcoming purchases
            {upcoming.length > 0 && <span className="count">{upcoming.length}</span>}
          </button>
        </div>
      )}
      {ready && tab === "upcoming" && <Upcoming sips={upcoming} />}
      {ready && tab === "holdings" && !holdings.data.length && (
        <Empty title="Your portfolio is empty">
          <p>Add a mutual fund or stock you bought, from any date. The price of that day is looked up for you.</p>
        </Empty>
      )}
      {ready && tab === "holdings" && holdings.data.length > 0 && (
        <>
          <Performance
            title="Invested and current value"
            valueName={chosen?.name ?? "Your portfolio"}
            assetType={chosen?.asset_type}
            refId={chosen?.ref}
            picker={
              <select aria-label="Show on the graph" value={scope} onChange={(event) => setScope(event.target.value)}>
                <option value="">All holdings</option>
                {holdings.data.map((item) => (
                  <option key={holdingKey(item)} value={holdingKey(item)}>
                    {item.name}
                  </option>
                ))}
              </select>
            }
          >
            <Totals totals={chosen ?? summary.data.total} />
          </Performance>
          <section className="card">
            <HoldingsTable
              holdings={holdings.data}
              inspected={scope}
              onInspect={(item) => {
                setScope(holdingKey(item));
                window.scrollTo({ top: 0 });
              }}
            />
          </section>
        </>
      )}
    </Page>
  );
}
