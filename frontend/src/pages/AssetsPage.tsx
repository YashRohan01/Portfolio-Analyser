import { useQuery } from "@tanstack/react-query";
import { portfolioApi } from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Totals } from "../components/Totals";
import { Empty, ErrorNote, Loading } from "../components/ui";
import { INVESTMENT } from "../lib/assets";

export function AssetsPage() {
  const summary = useQuery({ queryKey: ["summary", INVESTMENT], queryFn: () => portfolioApi.summary(INVESTMENT) });
  const holdings = useQuery({ queryKey: ["holdings", INVESTMENT], queryFn: () => portfolioApi.holdings(INVESTMENT) });
  return (
    <Page title="Other assets" actions={<AddTransaction start="asset" />}>
      <ErrorNote error={summary.error ?? holdings.error} />
      {(summary.isPending || holdings.isPending) && <Loading what="your assets" />}
      {holdings.data?.length === 0 && (
        <Empty title="No other assets yet">
          <p>Add fixed and recurring deposits, PPF, EPF, bonds, gold, silver, property and more. Interest is worked out for you.</p>
        </Empty>
      )}
      {summary.data && !!holdings.data?.length && (
        <>
          <Performance title="All other assets" valueName="Your assets" assetType={INVESTMENT}>
            <Totals totals={summary.data.total} />
          </Performance>
          <section className="card">
            <HoldingsTable holdings={holdings.data} />
          </section>
          <HoldingLines title="Value of each asset" assetType={INVESTMENT} />
        </>
      )}
    </Page>
  );
}
