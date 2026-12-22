import { ChartLine } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { PriceHistory } from "../api/market";
import { percent, tone } from "../lib/format";
import { LineChart } from "./LineChart";
import { useRange } from "./RangePicker";
import { Bone } from "./Skeleton";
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
  const { data } = history;
  return (
    <section className="card">
      <div className="section-head">
        <div>
          <Title icon={ChartLine}>{title}</Title>
          {data && data.change !== null && (
            <p>
              <strong className={tone(data.change)}>{percent(data.change)}</strong> <span className="hint">in this period</span>
              {data.yearly !== null && <span className="hint">, {percent(data.yearly)} a year</span>}
            </p>
          )}
        </div>
        {range.picker}
      </div>
      <ErrorNote error={history.error} />
      {history.isPending && <Bone height={20} />}
      {data && !data.points.length && <p className="hint">There are no prices in this period.</p>}
      {!!data?.points.length && (
        <LineChart
          label={title}
          rows={data.points}
          series={[{ key: "price", name, color: "var(--primary)" }]}
          prices
          waiting={history.isPlaceholderData}
        />
      )}
    </section>
  );
}
