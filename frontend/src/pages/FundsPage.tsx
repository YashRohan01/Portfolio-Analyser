import { useQuery } from "@tanstack/react-query";
import { portfolioApi } from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { Allocation } from "../components/Allocation";
import { FundTransactions } from "../components/FundTransactions";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Handoff } from "../components/Skeleton";
import { Totals } from "../components/Totals";
import { ErrorNote } from "../components/ui";
import { MUTUAL_FUND } from "../lib/assets";
import { summaryOutline } from "../lib/outlines";
import { counted } from "../lib/parts";

const SPLITS = [
  { value: "category", label: "Category" },
  { value: "issuer", label: "Fund house" },
  { value: "holding", label: "Fund" },
] as const;

const split = () => portfolioApi.allocation({ asset_type: MUTUAL_FUND });

export function FundsPage() {
  const summary = useQuery({ queryKey: ["summary", MUTUAL_FUND], queryFn: () => portfolioApi.summary(MUTUAL_FUND) });
  return (
    <Page title="Mutual funds" lead="Every fund you hold, with the latest NAV." actions={<AddTransaction start="fund" />}>
      <ErrorNote error={summary.error} />
      <Handoff data={summary.data} outline={summaryOutline(MUTUAL_FUND)} error={summary.error} what="your funds">
        {(summary) => (
          <>
            {summary.by_asset_type[MUTUAL_FUND] && (
              <>
                <Totals totals={summary.total} note={`Across ${counted(summary.holding_count, "fund")}`} />
                <div className="split">
                  <Performance title="All mutual funds" valueName="Your funds" assetType={MUTUAL_FUND} />
                  <Allocation title="Where it is" start="category" groups={SPLITS} ring load={split} name={MUTUAL_FUND} />
                </div>
                <section className="card">
                  <HoldingsTable assetType={MUTUAL_FUND} detailed />
                </section>
                <HoldingLines title="Value of each fund" assetType={MUTUAL_FUND} />
              </>
            )}
            <FundTransactions title="Transactions" />
          </>
        )}
      </Handoff>
    </Page>
  );
}
