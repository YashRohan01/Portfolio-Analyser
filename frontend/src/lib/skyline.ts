/** The bars behind the log in page, worked out for any moment. */

export const WIDTH = 14;
export const STEP = 34;

export type SkylineBar = {
  x: number;
  /** Part of the full height, from 0 to 1. */
  height: number;
  /** How green it is, from 0 to 1. */
  glow: number;
};

type Pointer = { x: number; strength: number; reach: number };

const RISE = 1.1; // seconds for one bar to grow to its place
const SPREAD = 0.9; // the last bar starts this much later than the first
const WAVE = 11; // seconds between two green waves

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const bell = (distance: number, reach: number) => Math.exp(-((distance / reach) ** 2));

export function barsAt(time: number, width: number, pointer: Pointer): SkylineBar[] {
  const count = Math.ceil(width / STEP) + 1;
  const wave = ((time % WAVE) / WAVE) * 1.6 * width - 0.3 * width;
  return Array.from({ length: count }, (_, index) => {
    const x = index * STEP;
    const place = index / count;
    const drift =
      Math.sin(index * 0.42 + time * 0.35) * 0.055 +
      Math.sin(index * 0.17 - time * 0.22) * 0.08 +
      Math.sin(index * 1.3 + time * 0.15) * 0.07;
    const grown = easeOut(Math.min(1, Math.max(0, (time - place * SPREAD) / RISE)));
    const near = bell(x - pointer.x, pointer.reach) * pointer.strength;
    const passing = bell(x - wave, STEP * 3.5) * 0.35;
    return {
      x,
      height: Math.max(0.02, (0.26 + place * 0.22 + drift + near * 0.2 + passing * 0.12) * grown),
      glow: Math.min(1, near * 0.75 + passing),
    };
  });
}
