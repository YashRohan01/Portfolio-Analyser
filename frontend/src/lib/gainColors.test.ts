import { expect, test } from "vitest";
import { GAIN_COLORS, gainStops, level } from "./gainColors";

test("green above, red below and white within 1% of the money invested", () => {
  expect(level(1100, 1000)).toBe("above");
  expect(level(900, 1000)).toBe("below");
  expect(level(1009, 1000)).toBe("near");
  expect(level(0, 0)).toBe("near");
});

test("a line of one colour has only its two ends", () => {
  const points = [0, 1, 2, 3].map((time) => ({ time, value: 20, invested: 10 }));
  expect(gainStops(points)).toEqual([
    { offset: 0, color: GAIN_COLORS.above },
    { offset: 1, color: GAIN_COLORS.above },
  ]);
});

test("the colour changes where the value crosses what was invested", () => {
  const values = [20, 20, 5, 5, 20];
  const stops = gainStops(values.map((value, time) => ({ time, value, invested: 10 })));
  const plain = stops.filter((stop) => !stop.color.startsWith("color-mix"));
  expect(plain.map((stop) => stop.offset)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  expect(plain[2].color).toBe(GAIN_COLORS.below);
});

test("one colour eases into the next: slow, fast, slow", () => {
  const stops = gainStops([20, 5].map((value, time) => ({ time, value, invested: 10 })));
  expect(stops.map((stop) => stop.offset)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  expect(stops.slice(1, 4).map((stop) => stop.color.match(/ (\d+)%/)![1])).toEqual(["16", "50", "84"]);
});

test("one point and no points", () => {
  expect(gainStops([])).toEqual([]);
  expect(gainStops([{ time: 5, value: 1, invested: 1 }])).toEqual([{ offset: 0, color: GAIN_COLORS.near }]);
});
