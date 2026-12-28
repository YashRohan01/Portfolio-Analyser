import { ChartPie } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type Analysis, portfolioApi } from "../api/portfolio";
import { toSlices } from "../lib/parts";
import { Donut } from "./Donut";
import { Segments } from "./Segments";
import { analysisOutline } from "../lib/outlines";
import { Handoff } from "./Skeleton";
import { ErrorNote, Title } from "./ui";

export const useAnalysis = () => useQuery({ queryKey: ["analysis"], queryFn: portfolioApi.analysis });

const VIEWS = [
  { value: "kinds", label: "Equity and debt" },
  { value: "sizes", label: "Company size" },
  { value: "indexes", label: "Index" },
] as const satisfies readonly { value: keyof Analysis; label: string }[];

/** What the money is really in, looking through the funds. */
export function HoldingsPie() {
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("kinds");
  const { data, error } = useAnalysis();
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={ChartPie}>Asset mix</Title>
        <Link to="/analysis?tool=own">Holdings analysis</Link>
      </div>
      <ErrorNote error={error} />
      <Handoff data={data} outline={analysisOutline} error={error}>
        {(data) => {
          const views = VIEWS.filter((item) => item.value === "kinds" || data[item.value].length);
          return (
            <>
              {views.length > 1 && <Segments label="Split by" options={views} value={view} onChange={setView} />}
              {data[view].length > 0 && <Donut lead slices={toSlices(data[view])} label="Asset mix" />}
              <p className="hint">Looks through your funds to what is inside them.</p>
            </>
          );
        }}
      </Handoff>
    </section>
  );
}
