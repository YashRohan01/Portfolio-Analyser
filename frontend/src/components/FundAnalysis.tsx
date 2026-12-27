import { ChartPie, Copy, Scale, Waypoints } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { type FundAnalysis as Data, type FundCheck, type FundCosts, portfolioApi } from "../api/portfolio";
import { holdingLink, MUTUAL_FUND } from "../lib/assets";
import { decimal, percent, rupees, share, tone } from "../lib/format";
import { fundAnalysisOutline, fundCostsOutline } from "../lib/outlines";
import { toSlices } from "../lib/parts";
import { Donut } from "./Donut";
import { FundInsights, InsideFunds } from "./Insights";
import { WithLogo } from "./Logo";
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

const gapOf = (fund: FundCheck) =>
  fund.yearly_return === null || fund.benchmark_return === null ? null : fund.yearly_return - fund.benchmark_return;

/** Why there is nothing to compare a fund with. */
const whyNot = (fund: FundCheck) => (fund.is_new ? "Held for less than a year" : "No index to compare with");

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

function Checks({ funds, costs }: { funds: FundCheck[]; costs?: FundCosts }) {
  const ratios = new Map(costs?.funds.map((fund) => [fund.ref, fund.expense_ratio]));
  return (
    <section className="card">
      <Title icon={Scale}>Each fund against its index</Title>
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
                <span className="sub">{fund.benchmark ? `Against the ${fund.benchmark}` : whyNot(fund)}</span>
              </WithLogo>
            ),
          },
          { label: "Worth", kind: "number", cell: (fund) => rupees(fund.value) },
          { label: "Your yearly return", kind: "number", cell: (fund) => percent(fund.yearly_return) },
          { label: "Its index", kind: "number", cell: (fund) => percent(fund.benchmark_return) },
          {
            label: "Difference",
            brief: "value",
            kind: "number",
            tone: (fund) => tone(gapOf(fund)),
            cell: (fund) => percent(gapOf(fund)),
          },
          {
            label: "Expense ratio",
            kind: "number",
            cell: (fund) => (ratios.has(fund.ref) ? `${decimal(ratios.get(fund.ref)!)}%` : "–"),
          },
        ]}
      />
      <p className="hint">
        The same money on the same days, put in an index of similar companies. The expense ratio is already taken out of the NAV.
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
