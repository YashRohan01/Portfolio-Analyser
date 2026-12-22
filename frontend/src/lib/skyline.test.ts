import { expect, test } from "vitest";
import { barsAt, STEP } from "./skyline";

const AWAY = { x: 0, strength: 0, reach: 200 };

test("the bars cover the whole width and stay inside the picture", () => {
  for (const time of [0, 0.5, 3, 60, 3600]) {
    const bars = barsAt(time, 1400, AWAY);
    expect(bars.at(-1)!.x).toBeGreaterThanOrEqual(1400 - STEP);
    for (const bar of bars) {
      expect(bar.height).toBeGreaterThan(0);
      expect(bar.height).toBeLessThanOrEqual(1);
      expect(bar.glow).toBeGreaterThanOrEqual(0);
      expect(bar.glow).toBeLessThanOrEqual(1);
    }
  }
});

test("they grow in one after the other", () => {
  const bars = barsAt(0.6, 1400, AWAY);
  expect(bars[2].height).toBeGreaterThan(bars.at(-2)!.height);
});

test("those near the pointer are higher and greener", () => {
  const [far, near] = [AWAY, { x: 10 * STEP, strength: 1, reach: 200 }].map((pointer) => barsAt(5, 1400, pointer)[10]);
  expect(near.height).toBeGreaterThan(far.height);
  expect(near.glow).toBeGreaterThan(far.glow);
});
