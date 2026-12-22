import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type AssetType, portfolioApi, type Timeline, type TimelineFilter } from "../api/portfolio";
import { percent, rupees, signedRupees, today, tone } from "../lib/format";
import { LineChart, type Row, type Series } from "./LineChart";
import { ErrorNote, Loading } from "./ui";

/** Each index keeps its colour, whichever others are shown. */
export const INDEXES = [
  { key: "NIFTY50", name: "Nifty 50", color: "var(--series-2)" },
  { key: "NIFTY500", name: "Nifty 500", color: "var(--series-3)" },
  { key: "MIDCAP150", name: "Midcap 150", color: "var(--series-4)" },
  { key: "SMALLCAP250", name: "Smallcap 250", color: "var(--series-5)" },
  { key: "SENSEX", name: "Sensex", color: "var(--series-7)" },
];

const RANGES = [
  { label: "1 year", years: 1 },
  { label: "3 years", years: 3 },
  { label: "5 years", years: 5 },
  { label: "All", years: 0 },
];

export function sinceDate(years: number): string | undefined {
  if (!years) return undefined;
  const [year, month, day] = today().split("-");
  return `${Number(year) - years}-${month}-${month === "02" && day === "29" ? "28" : day}`;
}

export function RangePicker({ years, onChange }: { years: number; onChange: (years: number) => void }) {
  return (
    <div className="segments" role="group" aria-label="Period">
      {RANGES.map((range) => (
        <button key={range.label} type="button" aria-pressed={years === range.years} onClick={() => onChange(range.years)}>
          {range.label}
        </button>
      ))}
    </div>
  );
}

export function IndexPicker({ chosen, onChange }: { chosen: string[]; onChange: (chosen: string[]) => void }) {
  return (
    <fieldset className="checks">
      <legend>Compare with the same money in</legend>
      {INDEXES.map((index) => (
        <label key={index.key}>
          <input
            type="checkbox"
            checked={chosen.includes(index.key)}
            onChange={(event) =>
              onChange(event.target.checked ? [...chosen, index.key] : chosen.filter((key) => key !== index.key))
            }
          />
          {index.name}
        </label>
      ))}
    </fieldset>
  );
}

const LUMP_SUM = { key: "LUMP_SUM", name: "All at once on day one", color: "var(--series-6)" };

export function TimelineView({ timeline, valueName, label }: { timeline: Timeline; valueName: string; label: string }) {
  const shown = [...INDEXES, LUMP_SUM].filter((index) => timeline.benchmarks.some((item) => item.key === index.key && item.available));
  const missing = timeline.benchmarks.filter((item) => !item.available);
  const series: Series[] = [
    { key: "value", name: valueName, color: "var(--series-1)" },
    { key: "invested", name: "Money invested", color: "var(--ink-soft)", step: true },
    ...shown,
  ];
  const rows: Row[] = timeline.points.map(({ date, benchmarks, ...values }) => ({ date, ...values, ...benchmarks }));
  const mine = timeline.points.at(-1)?.value ?? 0;
  return (
    <>
      <LineChart label={label} rows={rows} series={series} />
      {missing.length > 0 && (
        <p className="hint">
          No fund tracking {missing.map((item) => item.name).join(" or ")} is as old as your first investment here, so that comparison
          would not be fair.
        </p>
      )}
      {timeline.benchmarks.some((item) => item.available) && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>The same money in</th>
                <th className="num">Would be worth</th>
                <th className="num">Yearly return</th>
                <th className="num">Your difference</th>
              </tr>
            </thead>
            <tbody>
              {timeline.benchmarks
                .filter((item) => item.available)
                .map((item) => (
                  <tr key={item.key}>
                    <td>{item.name}</td>
                    <td className="num">{rupees(item.value)}</td>
                    <td className="num">{percent(item.yearly_return)}</td>
                    <td className={`num ${tone(mine - Number(item.value))}`}>{signedRupees(mine - Number(item.value))}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

type Props = {
  title: string;
  valueName?: string;
  assetType?: AssetType;
  refId?: string;
  /** Another source for the graph, with a name that tells its data apart. */
  load?: (filter: TimelineFilter) => Promise<Timeline>;
  name?: string;
  children?: ReactNode;
};

/** Value against money invested and against indexes, for the whole portfolio or any part of it. */
export function Performance({ title, valueName = "Worth", assetType, refId, load = portfolioApi.timeline, name = "", children }: Props) {
  const [years, setYears] = useState(0);
  const [indexes, setIndexes] = useState(["NIFTY50"]);
  const filter = { asset_type: assetType, ref: refId, benchmark: indexes, since: sinceDate(years) };
  const timeline = useQuery({
    queryKey: ["timeline", name, filter],
    queryFn: () => load(filter),
    placeholderData: keepPreviousData,
  });
  return (
    <section>
      <div className="section-head">
        <h2>{title}</h2>
        <RangePicker years={years} onChange={setYears} />
      </div>
      {children}
      <IndexPicker chosen={indexes} onChange={setIndexes} />
      <ErrorNote error={timeline.error} />
      {timeline.isPending && <Loading what="the graph" />}
      {timeline.data && <TimelineView timeline={timeline.data} valueName={valueName} label={title} />}
    </section>
  );
}
