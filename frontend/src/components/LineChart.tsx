import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart as Chart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { compactRupees, longDate, monthYear, rupees } from "../lib/format";
import { Button } from "./ui";

export type Series = {
  key: string;
  name: string;
  color: string;
  /** Money invested moves in steps and is context, so it is drawn thinner. */
  step?: boolean;
};

export type Row = { date: string } & Record<string, number | string | null>;

type Props = { label: string; rows: Row[]; series: Series[]; height?: number };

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

function ChartTooltip({ active, payload, series }: { active?: boolean; payload?: readonly { payload: Row }[]; series: Series[] }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const ordered = series.filter((item) => row[item.key] != null).sort((a, b) => Number(row[b.key] ?? 0) - Number(row[a.key] ?? 0));
  return (
    <div className="chart-tip">
      <p>{longDate(row.date)}</p>
      {ordered.map((item) => (
        <p key={item.key} className="chart-tip-row">
          <i className="swatch" style={{ background: item.color }} />
          <span>{item.name}</span>
          <b>{rupees(row[item.key])}</b>
        </p>
      ))}
    </div>
  );
}

export function LineChart({ label, rows, series, height = 320 }: Props) {
  const [asTable, setAsTable] = useState(false);
  const data = useMemo(() => rows.map((row) => ({ ...row, time: toTime(row.date) })), [rows]);
  if (!data.length) return null;
  const spanDays = (data[data.length - 1].time - data[0].time) / 86_400_000;
  const tick = (time: number) => (spanDays > 300 ? monthYear(toIso(time)) : longDate(toIso(time)).replace(/ \d{4}$/, ""));

  return (
    <figure className="chart" aria-label={label}>
      <figcaption>
        {series.length > 1 && (
          <ul className="legend">
            {series.map((item) => (
              <li key={item.key}>
                <i className="swatch" style={{ background: item.color }} />
                {item.name}
              </li>
            ))}
          </ul>
        )}
        <Button kind="quiet" onClick={() => setAsTable(!asTable)}>
          {asTable ? "Show graph" : "Show table"}
        </Button>
      </figcaption>
      {asTable ? (
        <DataTable rows={rows} series={series} />
      ) : (
        <ResponsiveContainer width="100%" height={height}>
          <Chart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="var(--rule)" />
            <XAxis
              dataKey="time"
              type="number"
              scale="time"
              domain={["dataMin", "dataMax"]}
              ticks={pickTicks(data)}
              tickFormatter={tick}
              tick={{ fill: "var(--ink-soft)", fontSize: 13 }}
              tickLine={false}
              axisLine={{ stroke: "var(--rule)" }}
              interval="preserveStartEnd"
              minTickGap={24}
            />
            <YAxis
              width={62}
              tickFormatter={compactRupees}
              tick={{ fill: "var(--ink-soft)", fontSize: 13 }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip cursor={{ stroke: "var(--ink-soft)" }} content={(props) => <ChartTooltip {...(props as object)} series={series} />} />
            {series.map((item) => (
              <Line
                key={item.key}
                dataKey={item.key}
                name={item.name}
                type={item.step ? "stepAfter" : "linear"}
                stroke={item.color}
                strokeWidth={item.step ? 1.5 : 2}
                dot={data.length === 1}
                activeDot={{ r: 4, stroke: "var(--page)", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            ))}
          </Chart>
        </ResponsiveContainer>
      )}
    </figure>
  );
}

function DataTable({ rows, series }: { rows: Row[]; series: Series[] }) {
  const step = Math.max(1, Math.floor(rows.length / 24));
  const shown = rows.filter((_, index) => (rows.length - 1 - index) % step === 0).reverse();
  return (
    <div className="table-wrap chart-table">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            {series.map((item) => (
              <th key={item.key} className="num">
                {item.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {shown.map((row) => (
            <tr key={row.date}>
              <td>{longDate(row.date)}</td>
              {series.map((item) => (
                <td key={item.key} className="num">
                  {rupees(row[item.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
