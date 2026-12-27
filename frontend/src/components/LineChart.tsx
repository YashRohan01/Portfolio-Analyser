import { useId, useMemo, useState } from "react";
import { Area, CartesianGrid, ComposedChart as Chart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { GAIN_COLORS, gainStops } from "../lib/gainColors";
import { compactRupees, longDate, monthYear, percent, rupees, rupeesExact, share } from "../lib/format";
import { ChartOutline } from "./ChartOutline";
import { useGhost } from "./Skeleton";
import { Table } from "./Table";
import { Button } from "./ui";

export type Series = {
  key: string;
  name: string;
  color: string;
  /** Reference lines, such as the money invested. */
  dashed?: boolean;
};

export type Row = { date: string } & Record<string, number | string | null>;

type LegendItem = Pick<Series, "name" | "color" | "dashed">;

type Props = {
  label: string;
  rows: Row[];
  series: Series[];
  height?: number;
  /** Grows with the card it is in, and is never lower than `height`. */
  fill?: boolean;
  /** Colour the "value" line by whether it is above or below the "invested" line, and shade the gap. */
  againstInvested?: boolean;
  /** For prices: paise matter, and the axis starts near the lowest one. */
  prices?: boolean;
  /** For ratios: 0.12 is shown as 12%. */
  percents?: boolean;
  /** One line with its surface filled in, on an axis that starts near the lowest value. */
  area?: boolean;
  /** Something else was chosen and is still on its way. */
  waiting?: boolean;
};

const GAIN_LEGEND: LegendItem[] = [
  { name: "Above invested", color: GAIN_COLORS.above },
  { name: "Close to invested", color: GAIN_COLORS.near },
  { name: "Below invested", color: GAIN_COLORS.below },
];

type Unit = Pick<Props, "prices" | "percents">;

const written = ({ prices, percents }: Unit) => (percents ? percent : prices ? rupeesExact : rupees);

/** Fades out without an edge. */
const EASED = [
  [0, 0.42],
  [0.25, 0.29],
  [0.5, 0.15],
  [0.75, 0.05],
  [1, 0],
];

const toTime = (iso: string) => new Date(`${iso}T00:00:00`).getTime();
const toIso = (time: number) => {
  const day = new Date(time);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
};

/** About five evenly spaced dates. */
function pickTicks(rows: { time: number }[]): number[] {
  const first = rows[0].time;
  const last = rows[rows.length - 1].time;
  if (first === last) return [first];
  return [0, 1, 2, 3, 4].map((step) => first + ((last - first) * step) / 4);
}

function Swatch({ color, dashed }: { color: string; dashed?: boolean }) {
  return <i className={dashed ? "swatch swatch-dashed" : "swatch"} style={{ color }} />;
}

function ChartTooltip({
  active,
  payload,
  series,
  ...unit
}: {
  active?: boolean;
  payload?: readonly { payload: Row }[];
  series: Series[];
} & Unit) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const ordered = series.filter((item) => row[item.key] != null).sort((a, b) => Number(row[b.key] ?? 0) - Number(row[a.key] ?? 0));
  return (
    <div className="chart-tip">
      <p>{longDate(row.date)}</p>
      {ordered.map((item) => (
        <p key={item.key} className="chart-tip-row">
          <Swatch color={item.color} dashed={item.dashed} />
          <span>{item.name}</span>
          <b>{written(unit)(row[item.key])}</b>
        </p>
      ))}
    </div>
  );
}

export function LineChart({ label, rows, series, height = 320, fill, againstInvested, prices, percents, area, waiting }: Props) {
  const gradient = useId();
  const isGhost = useGhost();
  const [asTable, setAsTable] = useState(false);
  const data = useMemo(
    () => rows.map((row) => ({ ...row, time: toTime(row.date), gap: [Number(row.invested), Number(row.value)] })),
    [rows],
  );
  const stops = useMemo(
    () =>
      againstInvested
        ? gainStops(rows.map((row) => ({ time: toTime(row.date), value: Number(row.value), invested: Number(row.invested) })))
        : [],
    [rows, againstInvested],
  );
  if (!data.length) return null;
  // A gradient can't be painted on a perfectly flat line, so one colour is used directly.
  const oneColor = stops.every((stop) => stop.color === stops[0].color);
  const gainPaint = oneColor ? stops[0]?.color : `url(#${gradient})`;
  const legend: LegendItem[] = againstInvested ? [...GAIN_LEGEND, ...series.filter((item) => item.key !== "value")] : series;
  const spanDays = (data[data.length - 1].time - data[0].time) / 86_400_000;
  // Drawn from left to right again when it shows another period or other lines, not when the same data comes back
  const drawing = [...series.map((item) => item.key), rows.length, JSON.stringify(rows[0]), JSON.stringify(rows.at(-1))].join();
  const tick = (time: number) => (spanDays > 300 ? monthYear(toIso(time)) : longDate(toIso(time)).replace(/ \d{4}$/, ""));

  return (
    <figure className={fill ? "chart fill" : "chart"} aria-label={label}>
      <figcaption>
        {series.length > 1 && (
          <ul className="legend">
            {legend.map((item) => (
              <li key={item.name}>
                <Swatch color={item.color} dashed={item.dashed} />
                {item.name}
              </li>
            ))}
          </ul>
        )}
        <Button kind="quiet" onClick={() => setAsTable(!asTable)}>
          {asTable ? "Show graph" : "Show table"}
        </Button>
      </figcaption>
      {isGhost ? (
        <ChartOutline height={height} fill={fill} />
      ) : asTable ? (
        <DataTable rows={rows} series={series} prices={prices} percents={percents} />
      ) : (
        <div className={`plot${waiting ? " waiting" : ""}${fill ? " fill" : ""}`} style={fill ? { minHeight: height } : undefined}>
          <ResponsiveContainer width="100%" height={fill ? "100%" : height}>
            <Chart key={drawing} data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
              {!oneColor && !area && (
                <defs>
                  <linearGradient id={gradient}>
                    {stops.map((stop) => (
                      <stop key={stop.offset} offset={stop.offset} style={{ stopColor: stop.color }} />
                    ))}
                  </linearGradient>
                </defs>
              )}
              {area && (
                <defs>
                  <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
                    {EASED.map(([offset, opacity]) => (
                      <stop key={offset} offset={offset} style={{ stopColor: series[0].color, stopOpacity: opacity }} />
                    ))}
                  </linearGradient>
                </defs>
              )}
              <CartesianGrid vertical={false} stroke="var(--raised)" />
              <XAxis
                dataKey="time"
                type="number"
                scale="time"
                domain={["dataMin", "dataMax"]}
                ticks={pickTicks(data)}
                tickFormatter={tick}
                tick={{ fill: "var(--ink-soft)", fontSize: 14, fontWeight: 500 }}
                tickLine={false}
                axisLine={false}
                interval="preserveStartEnd"
                minTickGap={24}
              />
              <YAxis
                width={62}
                tickCount={4}
                domain={againstInvested || prices || percents || area ? ["auto", "auto"] : [0, "auto"]}
                tickFormatter={percents ? share : compactRupees}
                tick={{ fill: "var(--ink-soft)", fontSize: 14, fontWeight: 500 }}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                cursor={{ stroke: "var(--ink-soft)" }}
                content={(props) => <ChartTooltip {...(props as object)} series={series} prices={prices} percents={percents} />}
              />
              {area && (
                <Area
                  dataKey={series[0].key}
                  type="linear"
                  stroke="none"
                  fill={`url(#${gradient})`}
                  baseValue="dataMin"
                  activeDot={false}
                  isAnimationActive={false}
                />
              )}
              {againstInvested && (
                <Area
                  dataKey="gap"
                  type="linear"
                  stroke="none"
                  fill={gainPaint}
                  fillOpacity={0.16}
                  activeDot={false}
                  isAnimationActive={false}
                />
              )}
              {series.map((item) => (
                <Line
                  key={item.key}
                  dataKey={item.key}
                  name={item.name}
                  type="linear"
                  stroke={againstInvested && item.key === "value" ? gainPaint : item.color}
                  strokeWidth={item.dashed ? 1.5 : 2}
                  strokeDasharray={item.dashed ? "5 4" : undefined}
                  dot={data.length === 1}
                  activeDot={{
                    r: 4,
                    fill: againstInvested && item.key === "value" ? "var(--ink)" : item.color,
                    stroke: "var(--card)",
                    strokeWidth: 2,
                  }}
                  isAnimationActive={false}
                />
              ))}
            </Chart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}

function DataTable({ rows, series, ...unit }: { rows: Row[]; series: Series[] } & Unit) {
  const step = Math.max(1, Math.floor(rows.length / 24));
  const shown = rows.filter((_, index) => (rows.length - 1 - index) % step === 0).reverse();
  return (
    <div className="chart-table">
      <Table
        size={series.length > 5 ? "large" : "medium"}
        rows={shown}
        rowKey={(row) => row.date}
        columns={[
          { label: "Date", cell: (row) => longDate(row.date), bare: true },
          ...series.map((item) => ({
            label: item.name,
            cell: (row: Row) => written(unit)(row[item.key]),
            kind: "number" as const,
          })),
        ]}
      />
    </div>
  );
}
