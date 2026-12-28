import { ChartPie, Copy, Layers, Waypoints } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { type FundAnalysis as Data, type FundCheck, type FundCosts, portfolioApi } from "../api/portfolio";
import { holdingLink, MUTUAL_FUND } from "../lib/assets";
import { decimal, percentExact, rupees, share, signedRupees, tone } from "../lib/format";
import { fundAnalysisOutline, fundCostsOutline } from "../lib/outlines";
import { toSlices } from "../lib/parts";
import { Donut } from "./Donut";
import { FundInsights, InsideFunds } from "./Insights";
import { WithLogo } from "./Logo";
import { useHoldingActions } from "./HoldingActions";
import { Handoff, Unknown, useKnown } from "./Skeleton";
import { Table } from "./Table";
import { Figure } from "./Totals";
import { ErrorNote, Title } from "./ui";

/** Comes from another source than the rest, which can take a while, so it never holds the page up. */
const useCosts = () => useQuery({ queryKey: ["fund-costs"], queryFn: portfolioApi.fundCosts, staleTime: 3_600_000, retry: false });

/** What the funds take out of the money each year. */
export function CostFigure() {
  const costs = useCosts();
  const { expense_ratio: ratio, yearly_cost: cost, funds, fund_count: count } = useKnown(costs.data, fundCostsOutline);
  if (costs.error || cost === null) return null;
  const waiting = !costs.data;
  return (
    <Figure
      name="Cost a year"
      note={
        <Unknown waiting={waiting}>
          {decimal(ratio)}% on average{funds.length < count && `, known for ${funds.length} of ${count}`}
        </Unknown>
      }
    >
      <Unknown waiting={waiting}>{rupees(cost)}</Unknown>
    </Figure>
  );
}

/** Every fund held, looked at together: how each one does, what is inside them and how alike they are. */
export function FundAnalysis() {
  const { data, error } = useQuery({ queryKey: ["fund-analysis"], queryFn: portfolioApi.fundAnalysis });
  const costs = useCosts();
  return (
    <>
      <ErrorNote error={error} />
      <Handoff data={data} outline={fundAnalysisOutline} error={error} what="the analysis of your funds">
        {(data) => (
          <>
            <Checks funds={data.funds} costs={costs.data} />
            <div className="halves">
              <section className="card">
                <Title icon={ChartPie}>What your funds are in</Title>
                <Donut slices={toSlices(data.inside.kinds)} label="What your funds are in" />
              </section>
              <Alike data={data} />
            </div>
            <section className="card">
              <Title icon={Waypoints}>Spread and risk</Title>
              <FundInsights data={data.insights} />
            </section>
            <InsideFunds data={data.insights} />
          </>
        )}
      </Handoff>
    </>
  );
}

/** On the units still held, so it is what the current value and the invested amount beside it differ by. */
const gainOf = (fund: FundCheck) => Number(fund.value) - Number(fund.invested);

function Checks({ funds, costs }: { funds: FundCheck[]; costs?: FundCosts }) {
  const ratios = new Map(costs?.funds.map((fund) => [fund.ref, fund.expense_ratio]));
  const { actions, dialogs } = useHoldingActions();
  return (
    <section className="card">
      <Title icon={Layers}>Your funds</Title>
      {dialogs}
      <Table
        size="medium"
        rows={funds}
        rowKey={(fund) => fund.ref}
        columns={[
          {
            label: "Fund",
            bare: true,
            cell: (fund) => (
              <WithLogo name={fund.name}>
                <Link to={holdingLink(MUTUAL_FUND, fund.ref)!}>{fund.name}</Link>
              </WithLogo>
            ),
          },
          {
            label: "Current (invested)",
            brief: "value",
            kind: "number",
            tone: (fund) => tone(gainOf(fund)),
            cell: (fund) => (
              <>
                {rupees(fund.value)}
                <span className="sub plain">({rupees(fund.invested)})</span>
              </>
            ),
          },
          {
            label: "Returns",
            kind: "number",
            tone: (fund) => tone(gainOf(fund)),
            cell: (fund) => (
              <>
                {signedRupees(gainOf(fund))}
                <span className={`sub ${tone(gainOf(fund))}`}>
                  {percentExact(Number(fund.invested) ? gainOf(fund) / Number(fund.invested) : null)}
                </span>
              </>
            ),
          },
          {
            label: "1 day change",
            brief: "under",
            kind: "number",
            tone: (fund) => tone(fund.day_change),
            cell: (fund) => (
              <>
                {signedRupees(fund.day_change)}
                <span className={`sub ${tone(fund.day_change)}`}>{percentExact(fund.day_change_ratio)}</span>
              </>
            ),
          },
          { label: "XIRR", kind: "number", cell: (fund) => percentExact(fund.yearly_return) },
          {
            label: "Expense ratio",
            kind: "number",
            cell: (fund) => (ratios.has(fund.ref) ? `${decimal(ratios.get(fund.ref)!)}%` : "–"),
          },
          { label: "Actions", kind: "actions", cell: (fund) => actions({ ...fund, asset_type: MUTUAL_FUND }) },
        ]}
      />
      <p className="hint">
        Returns are the current value less what you invested. XIRR is what that comes to in a year, counting when you put money in. The 1
        day change is between the last two published NAVs.
      </p>
    </section>
  );
}

/** Two funds with the same shares are one fund paid for twice. */
function Alike({ data: { overlaps, insights } }: { data: Data }) {
  return (
    <section className="card">
      <Title icon={Copy}>Funds that are alike</Title>
      {overlaps.length > 0 ? (
        <>
          <ul className="bars">
            {overlaps.map((pair) => (
              <li key={`${pair.first} ${pair.second}`}>
                <span className="bar-name">
                  {pair.first} and {pair.second}
                </span>
                <span />
                <span className="num">{share(pair.share)}</span>
                <span className="bar-track">
                  <i style={{ width: `${pair.share * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
          <p className="hint">How much of the money in both funds is in the same shares. The lower it is, the better they spread it.</p>
        </>
      ) : (
        <p className="hint">
          {insights.funds_known > 1 ? "Your funds have no shares in common." : "Needs two funds whose shares are known."}
        </p>
      )}
    </section>
  );
}
