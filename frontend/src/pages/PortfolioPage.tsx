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
  const holdings = useQuery({ queryKey: ["holdings"], queryFn: () => portfolioApi.holdings() });
  const insights = useQuery({ queryKey: ["insights"], queryFn: portfolioApi.insights });
  return (
    <Page title="My portfolio">
      <ErrorNote error={holdings.error} />
      {!holdings.error && (
        <Handoff ready={!!holdings.data} what="your portfolio" skeleton={<PageSkeleton />}>
          {() => (
            <>
              {holdings.data?.length === 0 && (
                <Empty title="Your portfolio is empty">
                  <p>Add a transaction from the dashboard, or set up a SIP.</p>
                </Empty>
              )}
              {!!holdings.data?.length && (
                <>
                  <section className="card">
                    <HoldingsTable holdings={holdings.data} detailed />
                  </section>
                  <HoldingLines title="Value of each holding" />
                  <Allocation />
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
