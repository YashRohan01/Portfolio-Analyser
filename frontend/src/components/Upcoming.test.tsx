import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { UpcomingEvent } from "../api/portfolio";
import { show } from "../test/render";
import { Upcoming } from "./Upcoming";

beforeEach(() => vi.useFakeTimers({ now: new Date(2024, 1, 27, 9), toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

const event = (what: UpcomingEvent["what"], on: string, name: string): UpcomingEvent => ({
  what,
  ref: "7",
  name,
  detail: "Every month",
  on,
  is_estimate: false,
  amount: "1000",
});

test("says in words what is close and what has already matured", () => {
  show(
    <Upcoming
      events={[
        event("MATURITY", "2024-02-20", "Old FD"),
        event("INTEREST", "2024-02-27", "Bond"),
        event("SIP", "2024-02-28", "Alpha Fund"),
        event("MATURITY", "2024-03-01", "New FD"),
      ]}
    />,
  );
  expect(screen.getByText("Already matured")).toBeInTheDocument();
  expect(screen.getByText("Paid today")).toBeInTheDocument();
  expect(screen.getByText("Due tomorrow")).toBeInTheDocument();
  expect(screen.getByText("SIP, every month")).toBeInTheDocument();
  expect(screen.getByText("Matures in 3 days")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Alpha Fund" })).toHaveAttribute("href", "/sips/7");
  expect(screen.getByRole("link", { name: "Bond" })).toHaveAttribute("href", "/assets/7");
});

test("an empty list explains what will show up", () => {
  show(<Upcoming events={[]} />);
  expect(screen.getByText("Payments and maturities will show up here")).toBeInTheDocument();
});
