import { useQuery } from "@tanstack/react-query";
import { portfolioApi } from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { StockTransactions } from "../components/StockTransactions";
import { Handoff } from "../components/Skeleton";
import { Totals } from "../components/Totals";
import { ErrorNote } from "../components/ui";
import { STOCK } from "../lib/assets";
import { summaryOutline } from "../lib/outlines";

export function StocksPage() {
  const summary = useQuery({ queryKey: ["summary", STOCK], queryFn: () => portfolioApi.summary(STOCK) });
  return (
    <Page title="Stocks and ETFs" lead="NSE and BSE, with the closing price of each day." actions={<AddTransaction start="stock" />}>
      <ErrorNote error={summary.error} />
      <Handoff data={summary.data} outline={summaryOutline(STOCK)} error={summary.error} what="your stocks">
        {(summary) => (
          <>
            {summary.by_asset_type[STOCK] && (
              <>
                <Totals totals={summary.total} />
                <Performance title="All stocks and ETFs" valueName="Your stocks" assetType={STOCK} />
                <section className="card">
                  <HoldingsTable assetType={STOCK} detailed />
                </section>
                <HoldingLines title="Value of each stock" assetType={STOCK} />
              </>
            )}
            <StockTransactions />
          </>
        )}
      </Handoff>
    </Page>
  );
}
