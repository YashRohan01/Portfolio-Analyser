import { expect, test } from "vitest";
import { give, step } from "./spring";

test("the page gives less the further it is pulled, the same way up and down", () => {
  expect(give(0)).toBeCloseTo(0);
  expect(give(100)).toBeGreaterThan(20);
  expect(give(200) - give(100)).toBeLessThan(give(100));
  expect(give(100_000)).toBeLessThanOrEqual(88);
  expect(give(-100)).toBe(-give(100));
});

test("the page stays while a finger holds it, and comes back without swinging past its place", () => {
  let now = { pull: 200, at: 0 };
  for (let frame = 0; frame < 60; frame++) now = step(now, 16, true);
  expect(now.at).toBeCloseTo(give(200), 1);
  for (let frame = 0; frame < 60; frame++) {
    const next = step(now, 16, false);
    expect(next.at).toBeLessThanOrEqual(now.at);
    expect(next.at).toBeGreaterThanOrEqual(0);
    now = next;
  }
  expect(now.at).toBeLessThan(0.3);
});
