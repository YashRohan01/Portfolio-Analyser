import { Title } from "./ui";
import { Building2, CircleGauge, Factory, Layers, Scale, TrendingDown, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Insights as InsightData, MarketCap } from "../api/portfolio";
import { holdingLink } from "../lib/assets";
import { percent, share } from "../lib/format";
import { ShareBars } from "./Allocation";
import { monthName } from "./FundHoldings";
import { healthWord } from "./Health";

const RISK = { LOW: "Low", MODERATE: "Moderate", HIGH: "High", VERY_HIGH: "Very high" };
const CAPS = [
  { key: "large", name: "Large" },
  { key: "mid", name: "Mid" },
  { key: "small", name: "Small" },
  { key: "other", name: "Not classed" },
] as const;

/** How the money is divided over companies, sizes and industries. Only what can be worked out is shown. */
export function Spread({ data }: { data: InsightData }) {
  const { sectors, overlap } = data;
  return (
    <>
      <div className="insights">
        <Companies data={data} />
        <Insight icon={Factory} title="Largest industry">
          {sectors[0] ? (
            <>
              <strong>
                {sectors[0].name}, {share(sectors[0].share)}
              </strong>
              {sectors.length > 1 && (
                <p>
                  Then{" "}
                  {sectors
                    .slice(1, 3)
                    .map((item) => `${item.name} (${share(item.share)})`)
                    .join(" and ")}
                  .
                </p>
              )}
            </>
          ) : (
            <Unknown>Needs a fund or stock with a known industry.</Unknown>
          )}
        </Insight>
        <Insight icon={Scale} title="Fund overlap">
          {overlap ? (
            <>
              <strong>{share(overlap.share)} in common</strong>
              <p>
                Between {overlap.first} and {overlap.second}, your most similar pair.
              </p>
            </>
          ) : (
            <Unknown>Needs two funds that hold shares.</Unknown>
          )}
        </Insight>
      </div>
      {data.companies.length > 1 && (
        <div className="stack">
          <h3>Largest companies</h3>
          <ShareBars slices={data.companies.slice(0, 5)} amounts={false} />
        </div>
      )}
      <Source data={data} />
    </>
  );
}

/** How many companies the money is in, and how large they are. */
function Companies({ data }: { data: InsightData }) {
  const { market_cap: caps } = data;
  return (
    <>
      <Insight icon={Building2} title="Diversification">
        {data.effective_companies !== null ? (
          <>
            <strong>{data.company_count} companies</strong>
            <p>
              As well spread as {Math.round(data.effective_companies)} equally large ones.
              {data.companies[0] && ` The largest is ${data.companies[0].name} at ${share(data.companies[0].share)}.`}
            </p>
          </>
        ) : (
          <Unknown>The companies inside your funds are not known yet.</Unknown>
        )}
      </Insight>
      <Insight icon={Layers} title="Company size">
        {caps ? <CapSplit caps={caps} /> : <Unknown>Needs a fund that holds shares.</Unknown>}
      </Insight>
    </>
  );
}

/** Where the holdings of the funds come from, and which are still missing. */
function Source({ data }: { data: InsightData }) {
  const waiting = data.funds - data.funds_known;
  if (!data.funds) return null;
  return (
    <p className="hint">
      {data.funds_known > 0 && data.month && (
        <>
          Fund holdings as of {monthName(data.month)}. <Credit />{" "}
        </>
      )}
      {waiting > 0 && `The holdings of ${waiting} of your ${data.funds} funds are not known yet. They are added in the daily update.`}
    </p>
  );
}

/** The spread and the risk of the funds alone, where their industries and what they share have cards of their own. */
export function FundInsights({ data }: { data: InsightData }) {
  return (
    <>
      <div className="insights">
        <Companies data={data} />
        <Insight icon={CircleGauge} title="Risk">
          <Swings data={data} />
        </Insight>
      </div>
      <Source data={data} />
    </>
  );
}

/** How bumpy the way was, and which funds stayed behind their index. */
export function Risk({ data }: { data: InsightData }) {
  const { lagging } = data;
  return (
    <div className="insights">
      <Insight icon={CircleGauge} title="Risk">
        <Swings data={data} />
      </Insight>
      <Insight icon={TrendingDown} title="Behind their index">
        {data.compared_funds === 0 ? (
          <Unknown>Needs an actively run equity fund held for a year.</Unknown>
        ) : (
          <>
            <strong>
              {lagging.length} of {data.compared_funds} {data.compared_funds === 1 ? "fund" : "funds"}
            </strong>
            {lagging.slice(0, 3).map((fund) => (
              <p key={fund.ref}>
                <Link to={holdingLink("MUTUAL_FUND", fund.ref)!}>{fund.name}</Link> made {percent(fund.yearly_return)} a year,{" "}
                {fund.benchmark} {percent(fund.benchmark_return)}.
              </p>
            ))}
            {!lagging.length && <p>All kept up with the same money in an index of similar companies.</p>}
          </>
        )}
      </Insight>
    </div>
  );
}

/** How much the results go up and down. */
function Swings({ data: { risk } }: { data: InsightData }) {
  if (!risk) return <Unknown>Needs about half a year of results.</Unknown>;
  return (
    <>
      <strong>{RISK[risk.level]}</strong>
      <p>
        Results swing by about {share(risk.volatility)} a year. The deepest fall in the last year was {share(risk.deepest_fall)}.
      </p>
    </>
  );
}

export const spreadSummary = ({ company_count, effective_companies, sectors }: InsightData) =>
  [effective_companies !== null && `${company_count} companies`, sectors[0] && `${share(sectors[0].share)} in ${sectors[0].name}`]
    .filter(Boolean)
    .join(", ") || "Not known yet";

export const riskSummary = ({ health, risk }: InsightData) =>
  [health && `${healthWord(health.score)}, ${health.score} out of 100`, risk && `${RISK[risk.level].toLowerCase()} risk`]
    .filter(Boolean)
    .join(", ") || "Needs more history";

/** The licence of the data asks for this wherever it is shown. */
export function Credit({ name = "Capital Friends", url = "https://capitalfriends.in" }: { name?: string; url?: string }) {
  return (
    <>
      Data:{" "}
      <a href={url} target="_blank" rel="noreferrer">
        {name}
      </a>
      .
    </>
  );
}

function CapSplit({ caps }: { caps: MarketCap }) {
  const shown = CAPS.filter((cap) => caps[cap.key] >= 0.005);
  return (
    <>
      <span className="cap-bar" aria-hidden>
        {shown.map((cap) => (
          <i key={cap.key} className={`cap-${cap.key}`} style={{ flexGrow: caps[cap.key] }} />
        ))}
      </span>
      <ul className="caps">
        {shown.map((cap) => (
          <li key={cap.key}>
            <i className={`cap-${cap.key}`} />
            {cap.name} {share(caps[cap.key])}
          </li>
        ))}
      </ul>
    </>
  );
}

function Insight({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <div className="insight">
      <h3>
        <Icon size={18} aria-hidden />
        {title}
      </h3>
      {children}
    </div>
  );
}

const Unknown = ({ children }: { children: ReactNode }) => <p>{children}</p>;

/** The companies and industries behind the whole portfolio. */
export function InsideFunds({ data }: { data: InsightData }) {
  if (!data.companies.length) return null;
  return (
    <div className="halves">
      <section className="card">
        <Title icon={Building2}>Largest companies</Title>
        <ShareBars slices={data.companies} />
        <p className="hint">Counts what your funds hold. {data.funds_known > 0 && <Credit />}</p>
      </section>
      {data.sectors.length > 0 && (
        <section className="card">
          <Title icon={Factory}>Largest industries</Title>
          <ShareBars slices={data.sectors} />
        </section>
      )}
    </div>
  );
}
