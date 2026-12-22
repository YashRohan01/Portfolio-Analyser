/** Colours a value line against what was invested: green above it, red below it, white close to it. */

export const GAIN_COLORS = { above: "var(--up)", near: "var(--near)", below: "var(--down)" };
type Level = keyof typeof GAIN_COLORS;

const NEAR = 0.01; // within 1% of the money invested

export function level(value: number, invested: number): Level {
  if (Math.abs(value - invested) <= Math.abs(invested) * NEAR) return "near";
  return value > invested ? "above" : "below";
}

export type Stop = { offset: number; color: string };

const EASE = [0.25, 0.5, 0.75];
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Blends one colour into the next slowly at both ends, so no hard band shows where they meet. */
function eased(from: Stop, to: Stop): Stop[] {
  if (from.color === to.color) return [];
  return EASE.map((t) => ({
    offset: from.offset + (to.offset - from.offset) * t,
    color: `color-mix(in oklab, ${to.color} ${Math.round(smooth(t) * 100)}%, ${from.color})`,
  }));
}

/** Gradient stops along the time axis. Runs of one colour are kept to their two ends. */
export function gainStops(points: { time: number; value: number; invested: number }[]): Stop[] {
  if (!points.length) return [];
  const first = points[0].time;
  const span = points[points.length - 1].time - first || 1;
  const levels = points.map((point) => level(point.value, point.invested));
  const turns = points.flatMap((point, index) =>
    levels[index - 1] === levels[index] && levels[index + 1] === levels[index]
      ? []
      : [{ offset: (point.time - first) / span, color: GAIN_COLORS[levels[index]] }],
  );
  return turns.flatMap((stop, index) => (index ? [...eased(turns[index - 1], stop), stop] : [stop]));
}
