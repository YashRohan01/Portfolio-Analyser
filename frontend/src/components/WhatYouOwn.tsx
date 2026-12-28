import { Building2, ChartPie } from "lucide-react";
import type { ReactNode } from "react";
import { type Part } from "../api/portfolio";
import { AddTransaction } from "./AddTransaction";
import { ShareBars } from "./Allocation";
import { Donut } from "./Donut";
import { monthName } from "./FundHoldings";
import { useAnalysis } from "./HoldingsPie";
import { Inside } from "./Inside";
import { Credit } from "./Insights";
import { Segments } from "./Segments";
import { SharePie } from "./SharePie";
import { Handoff } from "./Skeleton";
import { Empty, ErrorNote, Fold, Title } from "./ui";
import { rupees, share } from "../lib/format";
import { counted, type Money, toSlices } from "../lib/parts";
import { useKept } from "../lib/place";
import { analysisOutline } from "../lib/outlines";

const MONEY = [
  { value: "value", label: "Worth now" },
  { value: "invested", label: "Money you put in" },
] as const satisfies readonly { value: Money; label: string }[];

/** The whole portfolio, looking through the funds into the shares and bonds inside them. */
export function WhatYouOwn() {
  const [money, setMoney] = useKept<Money>("money", "value");
  const { data, error } = useAnalysis();
  const chart = { money };
  return (
    <>
      <ErrorNote error={error} />
      <Handoff data={data} outline={analysisOutline} error={error} what="your holdings">
        {(data) =>
          !data.instruments.length ? (
            <Empty icon={ChartPie} title="See what is inside your investments" action={<AddTransaction />}>
              <p>A fund can hold hundreds of stocks and bonds. Once you add one, this page adds them all up across your funds.</p>
            </Empty>
          ) : (
            <>
              <Inside />
              <Fold card title="Charts" summary="Asset types, company sizes and indexes" remember="own-charts">
                <div className="fold-charts">
                  <Segments label="Show" options={MONEY} value={money} onChange={setMoney} />
                  <div className="split">
                    <Chart {...chart} title="Equity, debt and more" parts={data.kinds} bars>
                      Deposits, provident funds and bonds count as debt, because they are money lent at interest.
                    </Chart>
                    <Sizes money={money} parts={data.sizes} />
                  </div>
                  <div className="thirds">
                    <SharePie />
                    <Chart {...chart} title="What you invested in" parts={data.instruments} one="investment" />
                    <Chart {...chart} title="What your debt is in" parts={data.debt} one="holding" />
                    <Chart {...chart} title="Indexes you follow" parts={data.indexes} one="fund">
                      From your index funds and ETFs.
                    </Chart>
                  </div>
                </div>
              </Fold>
              <p className="hint">
                {data.funds_known > 0 && data.month && (
                  <>
                    Fund holdings as of {monthName(data.month)}. <Credit name={data.credit} url={data.credit_url} />{" "}
                  </>
                )}
                {data.funds > data.funds_known &&
                  `What is inside ${data.funds - data.funds_known} of your ${counted(data.funds, "fund")} is not known yet, so the whole fund is counted by its kind.`}
              </p>
            </>
          )
        }
      </Handoff>
    </>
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
