import type { ReactNode } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { Slice } from "../api/portfolio";
import { DRAW_TIME, drawingOf, isStill } from "../lib/drawing";
import { compactRupees, rupees, share } from "../lib/format";

const SHOWN = 5;
export const SLICE_COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)", "var(--series-5)"];
const OTHER = "Everything else";

/** The largest slices, and the rest as one. */
export function foldSlices(slices: Slice[]): (Slice & { color: string })[] {
  const top = slices.slice(0, SHOWN).map((slice, index) => ({ ...slice, color: SLICE_COLORS[index] }));
  const rest = slices.slice(SHOWN);
  if (!rest.length) return top;
  const sum = (key: "value" | "share") => String(rest.reduce((total, slice) => total + Number(slice[key]), 0));
  return [...top, { name: OTHER, value: sum("value"), share: sum("share"), color: "var(--series-other)" }];
}

type Props = {
  slices: Slice[];
  label: string;
  /** Replaces the total in the middle, where only the shares matter. */
  middle?: ReactNode;
  /** What the total in the middle is. */
  unit?: string;
  /** A full pie, without a hole. */
  pie?: boolean;
  /** Something to say below the name of a part, such as how many companies are in it. */
  note?: (slice: Slice) => ReactNode;
};

/** Turns open from the top each time it shows something else. */
export function Donut({ slices, label, middle, unit = "worth now", pie, note }: Props) {
  const shown = foldSlices(slices);
  const whole = slices.reduce((sum, slice) => sum + Number(slice.value), 0);
  const data = shown.map((slice) => ({ ...slice, amount: Number(slice.value) }));
  return (
    <div className="donut-block">
      <div className="donut" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart key={drawingOf(slices)}>
            <Pie
              data={data}
              dataKey="amount"
              nameKey="name"
              innerRadius={pie ? 0 : "68%"}
              outerRadius="100%"
              startAngle={90}
              endAngle={-270}
              stroke="var(--card)"
              strokeWidth={data.length > 1 ? 3 : 0}
              isAnimationActive={!isStill()}
              animationBegin={0}
              animationDuration={DRAW_TIME}
              animationEasing="ease-out"
            >
              {data.map((slice) => (
                <Cell key={slice.name} fill={slice.color} />
              ))}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                const slice = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
                if (!slice) return null;
                return (
                  <div className="chart-tip">
                    <p>{slice.name}</p>
                    <p>
                      {!middle && `${rupees(slice.value)}, `}
                      <b>{share(slice.share)}</b>
                    </p>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        {!pie && (
          <p className="donut-middle">
            {middle ?? (
              <>
                <strong>{compactRupees(whole)}</strong>
                <span className="sub">{unit}</span>
              </>
            )}
          </p>
        )}
      </div>
      <ul className="donut-legend" aria-label={label}>
        {shown.map((slice) => (
          <li key={slice.name}>
            <i style={{ background: slice.color }} />
            <span className="bar-name">{slice.name}</span>
            <span className="num">{share(slice.share)}</span>
            {!middle && (
              <span className="sub">
                {rupees(slice.value)}
                {note?.(slice)}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
