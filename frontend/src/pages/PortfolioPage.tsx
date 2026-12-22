import { AddTransaction } from "../components/AddTransaction";
import { Wallet } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { type AssetType, portfolioApi } from "../api/portfolio";
import { Allocation } from "../components/Allocation";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { InsideFunds } from "../components/Insights";
import { Segments } from "../components/Segments";
import { Handoff, PageSkeleton } from "../components/Skeleton";
import { Empty, ErrorNote } from "../components/ui";
import { ASSET_NAMES } from "../lib/assets";
import { useKept } from "../lib/place";

export function PortfolioPage() {
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => portfolioApi.summary() });
  const [kind, setKind] = useKept<AssetType | "">("kind", "");
  const held = Object.keys(summary.data?.by_asset_type ?? {}) as AssetType[];
  const kinds: { value: AssetType | ""; label: string }[] = [
    { value: "", label: "All" },
    ...held.map((value) => ({ value, label: ASSET_NAMES[value] ?? value })),
  ];
  const any = held.length > 0;
  const insights = useQuery({ queryKey: ["insights"], queryFn: portfolioApi.insights });
  return (
    <Page title="My portfolio" lead="Every investment you hold, with what it cost and what it is worth.">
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
                  <div className="split">
                    <HoldingLines title="Value of each holding" />
                    <Allocation />
                  </div>
                  {kinds.length > 2 && <Segments label="Kind of investment" options={kinds} value={kind} onChange={setKind} />}
                  <section className="card">
                    <HoldingsTable key={kind} detailed assetType={kind || undefined} />
                  </section>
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
