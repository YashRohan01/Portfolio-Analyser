/** The four distances of a pill from the edges of its track, in pixels. */
export type Edges = { top: number; right: number; bottom: number; left: number };

const FRAMES = 12;
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const between = (from: number, to: number, t: number) => from + (to - from) * t;

/** The front edge sets off at once. The back edge waits a little and then catches up. */
export function glideFrames(from: Edges, to: Edges): Edges[] {
  const goesRight = to.left > from.left;
  return Array.from({ length: FRAMES + 1 }, (_, index) => {
    const time = index / FRAMES;
    const front = easeOut(Math.min(1, time / 0.6));
    const back = easeOut(Math.max(0, (time - 0.25) / 0.75));
    const both = easeOut(time);
    return {
      top: between(from.top, to.top, both),
      bottom: between(from.bottom, to.bottom, both),
      left: between(from.left, to.left, goesRight ? back : front),
      right: between(from.right, to.right, goesRight ? front : back),
    };
  });
}

/** The shape of the pill as a clip path. `line` pixels smaller all round, it is what lies inside its border. Its ends are half circles. */
export const toClip = ({ top, right, bottom, left }: Edges, line = 0) =>
  `inset(${top + line}px ${right + line}px ${bottom + line}px ${left + line}px round 99px)`;
