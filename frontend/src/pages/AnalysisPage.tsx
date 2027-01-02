import { ChartPie, CircleGauge, FlaskConical, type LucideIcon, Waypoints } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { Diversity } from "../components/Diversity";
import { Page } from "../components/Layout";
import { RiskAndCost } from "../components/RiskAndCost";
import { Segments } from "../components/Segments";
import { WhatIf } from "../components/WhatIf";
import { WhatYouOwn } from "../components/WhatYouOwn";
import { type Comparison, EVERYTHING } from "../lib/comparison";
import { useKept } from "../lib/place";

type Tool = "diversity" | "what-if" | "own" | "risk";

const TOOLS: { value: Tool; label: string; short?: string; icon: LucideIcon; lead: string }[] = [
  { value: "diversity", label: "Overlap", icon: Waypoints, lead: "See the stocks in your funds and how much they overlap." },
  { value: "what-if", label: "Try a fund", icon: FlaskConical, lead: "See what one more fund would change." },
  { value: "own", label: "Everything I own", short: "Everything", icon: ChartPie, lead: "Every stock, bond and deposit you own, also inside your funds." },
  { value: "risk", label: "Risk and cost", short: "Risk", icon: CircleGauge, lead: "How much your returns move, and what your funds cost." },
];

/** The tools that look into the portfolio. A link can open one of them, such as /analysis?tool=own. */
export function AnalysisPage() {
  const [params] = useSearchParams();
  const [tool, setTool] = useKept<Tool>("tool", TOOLS.find(({ value }) => value === params.get("tool"))?.value ?? "diversity");
  const [comparison, setComparison] = useKept<Comparison>("comparison", EVERYTHING);
  return (
    <Page title="Holdings analysis" lead={TOOLS.find(({ value }) => value === tool)!.lead}>
      <Segments
        tabs
        label="Tools"
        value={tool}
        onChange={setTool}
        options={TOOLS.map(({ value, label, short, icon: Icon }) => ({
          value,
          short,
          label: (
            <>
              <Icon size={16} aria-hidden />
              {label}
            </>
          ),
        }))}
      />
      {tool === "diversity" && <Diversity value={comparison} onChange={setComparison} />}
      {tool === "what-if" && (
        <WhatIf
          onReport={(next) => {
            setComparison(next);
            setTool("diversity");
            window.scrollTo(0, 0);
          }}
        />
      )}
      {tool === "own" && <WhatYouOwn />}
      {tool === "risk" && <RiskAndCost />}
    </Page>
  );
}
