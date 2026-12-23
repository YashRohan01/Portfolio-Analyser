import { ApiError } from "../api/client";
import { recovery } from "./recovery";

const passing = new ApiError(503, "Can't reach the database", 5);
const after = (error: Error | null) => recovery.refetchInterval({ state: { error } });

test("a page keeps asking while the server has lost its database", () => {
  expect(recovery.retry(3, passing)).toBe(true);
  expect(recovery.retry(4, passing)).toBe(false);
  expect(after(passing)).toBe(10_000);
});

test("other failures are not asked for again and again", () => {
  const source = new ApiError(503, "Yahoo Finance is not answering");
  expect(recovery.retry(2, source)).toBe(false);
  expect(recovery.retry(0, new ApiError(404, "Not found"))).toBe(false);
  expect([after(source), after(new ApiError(429, "Too many", 30)), after(null)]).toEqual([false, false, false]);
});
