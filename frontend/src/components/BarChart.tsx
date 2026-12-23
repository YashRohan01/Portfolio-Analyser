import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart as Chart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { compactRupees, longDate, monthYear, rupees } from "../lib/format";
import { ChartOutline } from "./ChartOutline";
import { useGhost } from "./Skeleton";
import { Table } from "./Table";
import { Button } from "./ui";

export type BarRow = { date: string; amount: number };

type Props = { label: string; name: string; rows: BarRow[]; step: "DAY" | "WEEK" | "MONTH"; height?: number };

const AXIS = { fill: "var(--ink-soft)", fontSize: 14, fontWeight: 500 };

/** One amount per day, week or month. */
export function BarChart({ label, name, rows, step, height = 240 }: Props) {
  const isGhost = useGhost();
  const [asTable, setAsTable] = useState(false);
  const short = (date: string) => (step === "MONTH" ? monthYear(date) : longDate(date).replace(/ \d{4}$/, ""));
  const full = (date: string) => (step === "MONTH" ? monthYear(date) : step === "WEEK" ? `Week from ${longDate(date)}` : longDate(date));
  return (
    <figure className="chart" aria-label={label}>
      <figcaption>
        <Button kind="quiet" onClick={() => setAsTable(!asTable)}>
          {asTable ? "Show graph" : "Show table"}
        </Button>
      </figcaption>
      {isGhost ? (
        <ChartOutline height={height} bars />
      ) : asTable ? (
        <div className="chart-table">
          <Table
            size="small"
            rows={rows.filter((row) => row.amount).reverse()}
            rowKey={(row) => row.date}
            columns={[
              { label: "Date", cell: (row) => full(row.date), bare: true },
              { label: name, cell: (row) => rupees(row.amount), kind: "number" },
            ]}
          />
        </div>
      ) : (
        <div className="plot">
          <ResponsiveContainer width="100%" height={height}>
            <Chart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barCategoryGap="22%">
              <CartesianGrid vertical={false} stroke="var(--raised)" />
              <XAxis dataKey="date" tickFormatter={short} tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis width={62} tickCount={4} tickFormatter={compactRupees} tick={AXIS} tickLine={false} axisLine={false} />
              <Tooltip
                cursor={{ fill: "var(--raised)" }}
                content={({ active, payload }) => {
                  const row = active ? (payload?.[0]?.payload as BarRow | undefined) : undefined;
                  return row ? (
                    <div className="chart-tip">
                      <p>{full(row.date)}</p>
                      <p>
                        <b>{rupees(row.amount)}</b>
                      </p>
                    </div>
                  ) : null;
                }}
              />
              <Bar dataKey="amount" name={name} fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
            </Chart>
          </ResponsiveContainer>
        </div>
      )}
    </figure>
  );
}
