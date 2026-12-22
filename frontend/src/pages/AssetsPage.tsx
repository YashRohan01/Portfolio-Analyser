import { useQuery } from "@tanstack/react-query";
import { portfolioApi } from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Handoff, PageSkeleton } from "../components/Skeleton";
import { Totals } from "../components/Totals";
import { Empty, ErrorNote } from "../components/ui";
import { INVESTMENT } from "../lib/assets";

export function AssetsPage() {
  const summary = useQuery({ queryKey: ["summary", INVESTMENT], queryFn: () => portfolioApi.summary(INVESTMENT) });
  const failed = summary.error;
  const any = !!summary.data?.by_asset_type[INVESTMENT];
  return (
    <Page title="Other assets" actions={<AddTransaction start="asset" />}>
      <ErrorNote error={failed} />
      {!failed && (
        <Handoff ready={!!summary.data} what="your assets" skeleton={<PageSkeleton />}>
          {() => (
            <>
              {!any && (
                <Empty title="No other assets yet">
                  <p>Add fixed and recurring deposits, PPF, EPF, bonds, gold, silver, property and more. Interest is worked out for you.</p>
                </Empty>
              )}
              {summary.data && any && (
                <>
                  <Performance title="All other assets" valueName="Your assets" assetType={INVESTMENT}>
                    <Totals totals={summary.data.total} />
                  </Performance>
                  <section className="card">
                    <HoldingsTable assetType={INVESTMENT} />
                  </section>
                  <HoldingLines title="Value of each asset" assetType={INVESTMENT} />
                </>
              )}
            </>
          )}
        </Handoff>
      )}
    </Page>
  );
}
