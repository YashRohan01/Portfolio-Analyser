import { useQuery } from "@tanstack/react-query";
import { portfolioApi } from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { StockTransactions } from "../components/StockTransactions";
import { Totals } from "../components/Totals";
import { ErrorNote, Loading } from "../components/ui";
import { STOCK } from "../lib/assets";

export function StocksPage() {
  const summary = useQuery({ queryKey: ["summary", STOCK], queryFn: () => portfolioApi.summary(STOCK) });
  const holdings = useQuery({ queryKey: ["holdings", STOCK], queryFn: () => portfolioApi.holdings(STOCK) });
  return (
    <Page title="Stocks and ETFs" actions={<AddTransaction start="stock" />}>
      <ErrorNote error={summary.error ?? holdings.error} />
      {(summary.isPending || holdings.isPending) && <Loading what="your stocks" />}
      {summary.data && !!holdings.data?.length && (
        <>
          <Performance title="All stocks and ETFs" valueName="Your stocks" assetType={STOCK}>
            <Totals totals={summary.data.total} />
          </Performance>
          <section className="card">
            <HoldingsTable holdings={holdings.data} detailed />
          </section>
          <HoldingLines title="Value of each stock" assetType={STOCK} />
        </>
      )}
      {holdings.data && <StockTransactions />}
    </Page>
  );
}
