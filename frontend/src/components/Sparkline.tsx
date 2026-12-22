import { signedRupees } from "../lib/format";

const WIDTH = 88;
const HEIGHT = 28;

/** The points of a line that fills the box from its lowest to its highest value. */
export function sparkPoints(values: number[]): string {
  const low = Math.min(...values);
  const span = Math.max(...values) - low;
  return values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * WIDTH;
      const y = span ? HEIGHT - ((value - low) / span) * HEIGHT : HEIGHT / 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

/** How the gain on one holding moved, small enough for a table. */
export function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return <span className="hint">Too new</span>;
  const change = values[values.length - 1] - values[0];
  return (
    <svg
      className={change < 0 ? "spark spark-down" : "spark spark-up"}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      role="img"
      aria-label={`Gain changed by ${signedRupees(change)} in a year`}
    >
      <polyline points={sparkPoints(values)} />
    </svg>
  );
}
