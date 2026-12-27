import { ChartLine } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { PriceHistory } from "../api/market";
import { percent, tone } from "../lib/format";
import { LineChart } from "./LineChart";
import { useRange } from "./RangePicker";
import { of as outlineOf, pricesOutline } from "../lib/outlines";
import { Handoff, Unknown, useKnown } from "./Skeleton";
import { ErrorNote, Title } from "./ui";

type Props = {
  title: string;
  /** What one price is called, such as "NAV". */
  name: string;
  /** Tells the prices of this fund or stock apart. */
  of: string;
  load: (period: { since?: string; until?: string }) => Promise<PriceHistory>;
};

/** Past prices of a fund, stock or ETF, held or not. */
export function PriceGraph({ title, name, of, load }: Props) {
  const range = useRange("1Y");
  const period = { since: range.since, until: range.until };
  const history = useQuery({
    queryKey: ["prices", of, period],
    queryFn: () => load(period),
    placeholderData: keepPreviousData,
    staleTime: 600_000,
    retry: false,
  });
  const outline = outlineOf(pricesOutline, of);
  const known = useKnown(history.data, outline);
  return (
    <section className="card fills">
      <div className="section-head">
        <div>
          <Title icon={ChartLine}>{title}</Title>
          {!history.error && known.change !== null && (
            <p>
              <Unknown waiting={!history.data}>
                <strong className={tone(known.change)}>{percent(known.change)}</strong> <span className="hint">in this period</span>
                {known.yearly !== null && <span className="hint">, {percent(known.yearly)} a year</span>}
              </Unknown>
            </p>
          )}
        </div>
        {range.picker}
      </div>
      <ErrorNote error={history.error} />
      <Handoff data={history.data} outline={outline} error={history.error}>
        {({ points }) =>
          points.length ? (
            <LineChart
              label={title}
              rows={points}
              series={[{ key: "price", name, color: "var(--primary)" }]}
              prices
              fill
              waiting={history.isPlaceholderData}
            />
          ) : (
            <p className="hint">There are no prices in this period.</p>
          )
        }
      </Handoff>
    </section>
  );
}
