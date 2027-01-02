import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const WORDS = /Kosh is waking up/;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules(); // nothing has been answered yet
});
afterEach(() => vi.useRealTimers());

async function open() {
  const { noticeSleep } = await import("../lib/waking");
  const { Waking } = await import("./Waking");
  render(<Waking />);
  return (seconds: number, fails = false) => {
    void noticeSleep(new Promise((resolve, reject) => setTimeout(fails ? reject : resolve, seconds * 1000))).catch(() => {});
  };
}
const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));

test("says that Kosh is waking up until all answers are there", async () => {
  const ask = await open();
  ask(30);
  ask(40);
  await wait(3);
  expect(screen.queryByText(WORDS)).toBeNull();
  await wait(2);
  expect(screen.getByText(WORDS)).toBeInTheDocument();
  await wait(30);
  expect(screen.getByText(WORDS)).toBeInTheDocument();
  await wait(10);
  expect(screen.queryByText(WORDS)).toBeNull();
});

test("a slow answer from a server that is awake is not called waking up", async () => {
  const ask = await open();
  ask(1);
  await wait(2);
  ask(20);
  await wait(10);
  expect(screen.queryByText(WORDS)).toBeNull();
  await wait(15 * 60); // long enough to fall asleep again
  ask(20);
  await wait(10);
  expect(screen.getByText(WORDS)).toBeInTheDocument();
});

test("it also goes away when nothing answers", async () => {
  const ask = await open();
  ask(10, true);
  await wait(5);
  expect(screen.getByText(WORDS)).toBeInTheDocument();
  await wait(6);
  expect(screen.queryByText(WORDS)).toBeNull();
});
