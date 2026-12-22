import { AddTransaction } from "../components/AddTransaction";
import { Wallet } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { portfolioApi } from "../api/portfolio";
import { Allocation } from "../components/Allocation";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { InsideFunds } from "../components/Insights";
import { Handoff, PageSkeleton } from "../components/Skeleton";
import { Empty, ErrorNote } from "../components/ui";

export function PortfolioPage() {
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => portfolioApi.summary() });
  const any = Object.keys(summary.data?.by_asset_type ?? {}).length > 0;
  const insights = useQuery({ queryKey: ["insights"], queryFn: portfolioApi.insights });
  return (
    <Page title="My portfolio">
      <ErrorNote error={summary.error} />
      {!summary.error && (
        <Handoff ready={!!summary.data} what="your portfolio" skeleton={<PageSkeleton />}>
          {() => (
            <>
              {!any && (
                <Empty icon={Wallet} title="Everything you own will be listed here" action={<AddTransaction />}>
                  <p>
                    Each fund, stock, deposit and other asset gets a line with what you paid, what it is worth now and its yearly return.
                  </p>
                </Empty>
              )}
              {any && (
                <>
                  <section className="card">
                    <HoldingsTable detailed />
                  </section>
                  <div className="split">
                    <HoldingLines title="Value of each holding" />
                    <Allocation />
                  </div>
                  {insights.data && <InsideFunds data={insights.data} />}
                </>
              )}
            </>
          )}
        </Handoff>
      )}
    </Page>
  );
}
