import { ChartLine } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type AssetType, portfolioApi, type Timeline, type TimelineFilter } from "../api/portfolio";
import { longDate, percent, rupees, signedRupees, tone } from "../lib/format";
import { LineChart, type Row, type Series } from "./LineChart";
import { Table } from "./Table";
import { useRange } from "./RangePicker";
import { of, timelineOutline } from "../lib/outlines";
import { Handoff } from "./Skeleton";
import { ErrorNote, Fold, Title } from "./ui";

/** Each index keeps its colour, whichever others are shown. */
export const INDEXES = [
  { key: "NIFTY50", name: "Nifty 50", color: "var(--series-1)" },
  { key: "NIFTY500", name: "Nifty 500", color: "var(--series-2)" },
  { key: "MIDCAP150", name: "Midcap 150", color: "var(--series-3)" },
  { key: "SMALLCAP250", name: "Smallcap 250", color: "var(--series-4)" },
  { key: "SENSEX", name: "Sensex", color: "var(--series-6)" },
];

function IndexPicker({ chosen, onChange }: { chosen: string[]; onChange: (chosen: string[]) => void }) {
  return (
    <fieldset className="checks">
      <legend>Compare with the same money in</legend>
      {INDEXES.map((index) => (
        <label key={index.key}>
          <input
            type="checkbox"
            checked={chosen.includes(index.key)}
            onChange={(event) => onChange(event.target.checked ? [...chosen, index.key] : chosen.filter((key) => key !== index.key))}
          />
          {index.name}
        </label>
      ))}
    </fieldset>
  );
}

const LUMP_SUM = { key: "LUMP_SUM", name: "All at once on day one", color: "var(--series-8)", dashed: true };

type ViewProps = {
  waiting: boolean;
  timeline: Timeline;
  valueName: string;
  label: string;
  indexes: string[];
  onIndexes: (chosen: string[]) => void;
  who: "You" | "Together";
};

function TimelineView({ waiting, timeline, valueName, label, indexes, onIndexes, who }: ViewProps) {
  const available = timeline.benchmarks.filter((item) => item.available);
  const missing = timeline.benchmarks.filter((item) => !item.available);
  const shown = [...INDEXES, LUMP_SUM].filter((index) => available.some((item) => item.key === index.key));
  const series: Series[] = [
    { key: "value", name: valueName, color: "var(--ink)" },
    { key: "invested", name: "Money invested", color: "var(--ink-soft)", dashed: true },
    ...shown,
  ];
  const rows: Row[] = timeline.points.map(({ date, benchmarks, ...values }) => ({ date, ...values, ...benchmarks }));
  const mine = timeline.points.at(-1)?.value ?? 0;
  const [first] = available;
  const ahead = first && mine - Number(first.value);
  return (
    <>
      <LineChart label={label} rows={rows} series={series} againstInvested waiting={waiting} />
      <Fold
        title="Compare with an index"
        remember="compare"
        summary={
          first
            ? `${who === "You" ? "You are" : "Together you are"} ${rupees(Math.abs(ahead))} ${ahead < 0 ? "behind" : "ahead of"} the same money in ${first.name}`
            : "Nothing chosen"
        }
      >
        <IndexPicker chosen={indexes} onChange={onIndexes} />
        {missing.length > 0 && (
          <p className="hint">
            No fund tracking {missing.map((item) => item.name).join(" or ")} is as old as the first investment here, so that comparison
            would not be fair.
          </p>
        )}
        {available.length > 0 && (
          <Table
            size="small"
            rows={available}
            rowKey={(item) => item.key}
            columns={[
              { label: "The same money in", cell: (item) => item.name, bare: true },
              { label: "Would be worth", cell: (item) => rupees(item.value), kind: "number" },
              { label: "Yearly return", cell: (item) => percent(item.yearly_return), kind: "number" },
              {
                label: who === "You" ? "Your difference" : "Your difference together",
                cell: (item) => signedRupees(mine - Number(item.value)),
                kind: "number",
                tone: (item) => tone(mine - Number(item.value)),
              },
            ]}
          />
        )}
      </Fold>
    </>
  );
}

/** What happened between the two ends of the graph. */
function PeriodFacts({ period, who }: { period: Timeline["period"]; who: ViewProps["who"] }) {
  if (!period) return null;
  const added = Number(period.added);
  return (
    <dl className="period">
      <div>
        <dt>
          <span className="is-data">{longDate(period.start)}</span>
        </dt>
        <dd>{rupees(period.start_value)}</dd>
      </div>
      <div>
        <dt>
          {who === "You" && "You "}
          {who === "You" ? (added < 0 ? "took out" : "added") : added < 0 ? "Taken out" : "Added"}
        </dt>
        <dd>{rupees(Math.abs(added))}</dd>
      </div>
      <div>
        <dt>Gain in this period</dt>
        <dd className={tone(period.gain)}>
          {signedRupees(period.gain)} <small>{percent(period.gain_ratio)}</small>
        </dd>
      </div>
      <div>
        <dt>
          <span className="is-data">{longDate(period.end)}</span>
        </dt>
        <dd>{rupees(period.end_value)}</dd>
      </div>
    </dl>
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
  /** Whose money it is: one person's, or that of several. */
  who?: ViewProps["who"];
  /** Sits beside the title, to choose what the graph shows. */
  picker?: ReactNode;
  /** Something else to draw for the chosen period, in place of the one line against what was invested. */
  instead?: (period: { since?: string; until?: string }) => ReactNode;
  children?: ReactNode;
};

/** Value against money invested and against indexes, for the whole portfolio or any part of it. */
export function Performance({
  title,
  valueName = "Worth",
  assetType,
  refId,
  load = portfolioApi.timeline,
  name = "",
  who = "You",
  picker,
  instead,
  children,
}: Props) {
  const range = useRange();
  const [indexes, setIndexes] = useState(["NIFTY50"]);
  const filter = { asset_type: assetType, ref: refId, benchmark: indexes, since: range.since, until: range.until };
  const timeline = useQuery({
    queryKey: ["timeline", name, filter],
    queryFn: () => load(filter),
    placeholderData: keepPreviousData,
    enabled: !instead,
  });
  return (
    <section className="card">
      <div className="section-head">
        <div className="toolbar">
          <Title icon={ChartLine}>{title}</Title>
          {picker}
        </div>
        {range.picker}
      </div>
      {children}
      {instead ? (
        instead(range)
      ) : (
        <>
          <ErrorNote error={timeline.error} />
          <Handoff data={timeline.data} outline={of(timelineOutline, name, assetType, refId)} error={timeline.error}>
            {(data) => (
              <>
                {/* For the whole time, the totals already say this */}
                {(range.since || range.until) && <PeriodFacts period={data.period} who={who} />}
                <TimelineView
                  waiting={timeline.isPlaceholderData}
                  timeline={data}
                  valueName={valueName}
                  label={title}
                  indexes={indexes}
                  onIndexes={setIndexes}
                  who={who}
                />
              </>
            )}
          </Handoff>
        </>
      )}
    </section>
  );
}
