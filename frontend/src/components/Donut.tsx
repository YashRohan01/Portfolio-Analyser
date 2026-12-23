import type { ReactNode } from "react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { Slice } from "../api/portfolio";
import { DRAW_TIME, drawingOf, isStill } from "../lib/drawing";
import { compactRupees, rupees, share } from "../lib/format";
import { partColors, REST } from "../lib/partColors";

const SHOWN = 6;
const OTHER = "Everything else";

/** The largest slices, and the rest as one. */
export function foldSlices(slices: Slice[]): (Slice & { color: string })[] {
  const colors = partColors(slices.map((slice) => slice.name));
  const top = slices.slice(0, SHOWN).map((slice, index) => ({ ...slice, color: colors[index] }));
  const rest = slices.slice(SHOWN);
  if (rest.length === 1) return [...top, { ...rest[0], color: REST }];
  if (!rest.length) return top;
  const sum = (key: "value" | "share") => String(rest.reduce((total, slice) => total + Number(slice[key]), 0));
  return [...top, { name: OTHER, value: sum("value"), share: sum("share"), color: REST }];
}

type Props = {
  slices: Slice[];
  label: string;
  /** Replaces the total in the middle, where only the shares matter. */
  middle?: ReactNode;
  /** Whether each part says its amount. Without a `middle` it always does. */
  amounts?: boolean;
  /** What the total in the middle is. */
  unit?: string;
  /** The largest part goes in the middle, instead of the total. */
  lead?: boolean;
  /** Something to say below the name of a part, such as how many companies are in it. */
  note?: (slice: Slice) => ReactNode;
};

/** Turns open from the top each time it shows something else. */
export function Donut({ slices, label, middle, amounts = !middle, unit = "worth now", lead, note }: Props) {
  const shown = foldSlices(slices);
  const whole = slices.reduce((sum, slice) => sum + Number(slice.value), 0);
  const largest = slices.reduce((most, slice) => (Number(slice.value) > Number(most.value) ? slice : most), slices[0]);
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
              innerRadius="70%"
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
                      {amounts && `${rupees(slice.value)}, `}
                      <b>{share(slice.share)}</b>
                    </p>
                  </div>
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-middle">
          {middle ?? (
            <>
              <strong>{lead ? share(largest.share) : compactRupees(whole)}</strong>
              <span className="sub">{lead ? largest.name : unit}</span>
            </>
          )}
        </div>
      </div>
      <ul className="donut-legend" aria-label={label}>
        {shown.map((slice) => (
          <li key={slice.name}>
            <i style={{ background: slice.color }} />
            <span className="bar-name">{slice.name}</span>
            {amounts && <span className="num">{rupees(slice.value)}</span>}
            <span className="num">{share(slice.share)}</span>
            {note?.(slice) && <span className="sub">{note(slice)}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
