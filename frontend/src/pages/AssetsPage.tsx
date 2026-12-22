import { Landmark } from "lucide-react";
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
    <Page
      title="Other assets"
      lead="Deposits, provident funds, bonds, gold and everything else you own."
      actions={<AddTransaction start="asset" />}
    >
      <ErrorNote error={failed} />
      {!failed && (
        <Handoff ready={!!summary.data} what="your assets" skeleton={<PageSkeleton />}>
          {() => (
            <>
              {!any && (
                <Empty
                  icon={Landmark}
                  title="Add deposits, provident funds, bonds, gold and more"
                  steps={[
                    "Press “Add asset” and pick one of 48 types, such as fixed deposit, PPF or gold coin.",
                    "Enter what your receipt or passbook says. Interest is worked out from the rate and the dates.",
                    "See its value every day, and get a reminder here before it matures.",
                  ]}
                />
              )}
              {summary.data && any && (
                <>
                  <Totals totals={summary.data.total} />
                  <Performance title="All other assets" valueName="Your assets" assetType={INVESTMENT} />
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
