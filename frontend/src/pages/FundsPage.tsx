import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, ChartNoAxesCombined, List } from "lucide-react";
import { portfolioApi } from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { Allocation } from "../components/Allocation";
import { CostFigure, FundAnalysis } from "../components/FundAnalysis";
import { FundTransactions } from "../components/FundTransactions";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Segments } from "../components/Segments";
import { Handoff } from "../components/Skeleton";
import { Totals } from "../components/Totals";
import { ErrorNote } from "../components/ui";
import { MUTUAL_FUND } from "../lib/assets";
import { summaryOutline } from "../lib/outlines";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";

const SPLITS = [
  { value: "category", label: "Category" },
  { value: "issuer", label: "Fund house" },
  { value: "holding", label: "Fund" },
] as const;

const TABS = [
  { value: "analysis", name: "Analysis", icon: ChartNoAxesCombined },
  { value: "holdings", name: "Holdings", icon: List },
  { value: "transactions", name: "Transactions", icon: ArrowLeftRight },
] as const;
type Tab = (typeof TABS)[number]["value"];

const OPTIONS = TABS.map(({ value, name, icon: Icon }) => ({
  value,
  label: (
    <>
      <Icon size={16} aria-hidden />
      {name}
    </>
  ),
}));

const split = () => portfolioApi.allocation({ asset_type: MUTUAL_FUND });

export function FundsPage() {
  const [tab, setTab] = useKept<Tab>("tab", "analysis");
  const summary = useQuery({ queryKey: ["summary", MUTUAL_FUND], queryFn: () => portfolioApi.summary(MUTUAL_FUND) });
  return (
    <Page title="Mutual funds" lead="How the funds you hold are doing, and what is inside them." actions={<AddTransaction start="fund" />}>
      <ErrorNote error={summary.error} />
      <Handoff data={summary.data} outline={summaryOutline(MUTUAL_FUND)} error={summary.error} what="your funds">
        {(summary) =>
          // Without any fund left, the past purchases and sales are all there is
          !summary.by_asset_type[MUTUAL_FUND] ? (
            <FundTransactions title="Transactions" />
          ) : (
            <>
              <Segments tabs label="Mutual funds" options={OPTIONS} value={tab} onChange={setTab} />
              {tab === "analysis" && (
                <>
                  <Totals totals={summary.total} note={`Across ${counted(summary.holding_count, "fund")}`}>
                    <CostFigure />
                  </Totals>
                  <div className="split">
                    <Performance title="All mutual funds" valueName="Your funds" assetType={MUTUAL_FUND} />
                    <Allocation title="Where it is" start="category" groups={SPLITS} ring load={split} name={MUTUAL_FUND} />
                  </div>
                  <FundAnalysis />
                </>
              )}
              {tab === "holdings" && (
                <>
                  <section className="card">
                    <HoldingsTable assetType={MUTUAL_FUND} detailed />
                  </section>
                  <HoldingLines title="Value of each fund" assetType={MUTUAL_FUND} />
                </>
              )}
              {tab === "transactions" && <FundTransactions title="Transactions" />}
            </>
          )
        }
      </Handoff>
    </Page>
  );
}
