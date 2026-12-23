import { Building2, ChartPie } from "lucide-react";
import type { ReactNode } from "react";
import { type Part } from "../api/portfolio";
import { AddTransaction } from "../components/AddTransaction";
import { ShareBars } from "../components/Allocation";
import { Donut } from "../components/Donut";
import { monthName } from "../components/FundHoldings";
import { useAnalysis } from "../components/HoldingsPie";
import { Inside } from "../components/Inside";
import { Credit } from "../components/Insights";
import { Page } from "../components/Layout";
import { Segments } from "../components/Segments";
import { SharePie } from "../components/SharePie";
import { Handoff, PageSkeleton } from "../components/Skeleton";
import { Empty, ErrorNote, Title } from "../components/ui";
import { rupees, share } from "../lib/format";
import { counted, type Money, toSlices } from "../lib/parts";
import { useKept } from "../lib/place";

const MONEY = [
  { value: "value", label: "Worth now" },
  { value: "invested", label: "Money you put in" },
] as const satisfies readonly { value: Money; label: string }[];

/** The whole portfolio, looking through the funds into the shares and bonds inside them. */
export function AnalysisPage() {
  const [money, setMoney] = useKept<Money>("money", "value");
  const { data, error } = useAnalysis();
  const chart = { money };
  return (
    <Page title="Holdings analysis" lead="Looks through your funds and ETFs to the stocks and bonds inside them.">
      <ErrorNote error={error} />
      {!error && (
        <Handoff ready={!!data} what="your holdings" skeleton={<PageSkeleton />}>
          {() =>
            !data!.instruments.length ? (
              <Empty icon={ChartPie} title="See what is inside your investments" action={<AddTransaction />}>
                <p>A fund can hold hundreds of stocks and bonds. Once you add one, this page adds them all up across your funds.</p>
              </Empty>
            ) : (
              <>
                <Segments label="Show" options={MONEY} value={money} onChange={setMoney} />
                <div className="split">
                  <Chart {...chart} title="Equity, debt and more" parts={data!.kinds} bars>
                    Deposits, provident funds and bonds count as debt, because they are money lent at interest.
                  </Chart>
                  <Sizes money={money} parts={data!.sizes} />
                </div>
                <div className="thirds">
                  <SharePie />
                  <Chart {...chart} title="What you invested in" parts={data!.instruments} one="investment" />
                  <Chart {...chart} title="What your debt is in" parts={data!.debt} one="holding" />
                  <Chart {...chart} title="Indexes you follow" parts={data!.indexes} one="fund">
                    From your index funds and ETFs.
                  </Chart>
                </div>
                <Inside />
                <p className="hint">
                  {data!.funds_known > 0 && data!.month && (
                    <>
                      Fund holdings as of {monthName(data!.month)}. <Credit name={data!.credit} url={data!.credit_url} />{" "}
                    </>
                  )}
                  {data!.funds > data!.funds_known &&
                    `What is inside ${data!.funds - data!.funds_known} of your ${counted(data!.funds, "fund")} is not known yet, so the whole fund is counted by its kind.`}
                </p>
              </>
            )
          }
        </Handoff>
      )}
    </Page>
  );
}

type ChartProps = { title: string; parts: Part[]; money: Money; bars?: boolean; one?: string; children?: ReactNode };

/** How much of the money is in large, mid-size and small companies. */
function Sizes({ parts, money }: { parts: Part[]; money: Money }) {
  const slices = toSlices(parts, money);
  if (!slices.length) return null;
  return (
    <section className="card">
      <Title icon={Building2}>Large, mid and small companies</Title>
      <dl className="sizes">
        {slices.map((slice) => (
          <div key={slice.name}>
            <dt>{slice.name}</dt>
            <dd className="hint">
              {counted(slice.count, "stock")}, {rupees(slice.value)}
            </dd>
            <dd>{share(slice.share)}</dd>
          </div>
        ))}
      </dl>
      <p className="hint">“Not classed” is for foreign companies and shares without a known size.</p>
    </section>
  );
}

/** Left out when there is nothing of its kind. */
function Chart({ title, parts, money, bars, one, children }: ChartProps) {
  const slices = toSlices(parts, money);
  if (!slices.length) return null;
  const middle = money === "invested" ? "put in" : "worth now";
  return (
    <section className="card">
      <Title icon={ChartPie}>{title}</Title>
      {bars ? (
        <ShareBars slices={slices} />
      ) : (
        <Donut
          slices={slices}
          label={title}
          unit={middle}
          note={(slice) => {
            const count = slices.find((item) => item.name === slice.name)?.count;
            return one && count && counted(count, one);
          }}
        />
      )}
      {children && <p className="hint">{children}</p>}
    </section>
  );
}
