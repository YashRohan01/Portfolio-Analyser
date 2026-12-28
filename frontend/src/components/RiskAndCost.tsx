import { useQuery } from "@tanstack/react-query";
import { CircleGauge } from "lucide-react";
import { portfolioApi } from "../api/portfolio";
import { insightsOutline } from "../lib/outlines";
import { CostFigure } from "./FundAnalysis";
import { Risk } from "./Insights";
import { Handoff } from "./Skeleton";
import { ErrorNote, Title } from "./ui";

/** How bumpy the portfolio is, how it keeps up with an index, and what its funds cost. */
export function RiskAndCost() {
  const { data, error } = useQuery({ queryKey: ["insights"], queryFn: portfolioApi.insights });
  return (
    <>
      <ErrorNote error={error} />
      <Handoff data={data} outline={insightsOutline} error={error} what="the risk">
        {(data) => (
          <>
            {data.funds > 0 && (
              <dl className="stats">
                <CostFigure />
              </dl>
            )}
            <section className="card">
              <Title icon={CircleGauge}>Risk and returns</Title>
              <Risk data={data} />
            </section>
          </>
        )}
      </Handoff>
    </>
  );
}
