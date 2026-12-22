import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { AssetEvent } from "../api/assets";
import type { Sip } from "../api/sips";
import { show } from "../test/render";
import { matured, Upcoming, upcomingEvents } from "./Upcoming";

beforeEach(() => vi.useFakeTimers({ now: new Date(2024, 1, 27, 9), toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

const sip = (id: number, next_date: string | null, status = "ACTIVE") =>
  ({ id, next_date, status, scheme_name: `Fund ${id}`, frequency: "Every month", amount: "500" }) as Sip;
const asset = (id: number, what: AssetEvent["what"], on: string): AssetEvent => ({
  investment_id: id,
  name: `Asset ${id}`,
  type_name: "FD",
  what,
  on,
  amount: "1000",
});

test("puts SIPs, instalments and maturities in one list, nearest first", () => {
  const events = upcomingEvents(
    [sip(1, "2024-03-05"), sip(2, "2024-02-28", "PAUSED"), sip(3, null)],
    [asset(1, "MATURITY", "2024-02-28"), asset(2, "INSTALMENT", "2024-03-10")],
  );
  expect(events.map((item) => item.key)).toEqual(["asset-1-MATURITY", "sip-1", "asset-2-INSTALMENT"]);
});

test("says in words what is close and what has already matured", () => {
  const events = upcomingEvents(
    [],
    [asset(1, "MATURITY", "2024-02-20"), asset(2, "MATURITY", "2024-03-01"), asset(3, "INTEREST", "2024-02-27")],
  );
  show(<Upcoming events={events} />);
  expect(screen.getByText("Already matured")).toBeInTheDocument();
  expect(screen.getByText("Matures in 3 days")).toBeInTheDocument();
  expect(screen.getByText("Paid today")).toBeInTheDocument();
  expect(matured(events)).toBe("1 investment has matured. Record what you received");
  expect(matured([])).toBeNull();
});

test("an empty list explains what will show up", () => {
  show(<Upcoming events={[]} />);
  expect(screen.getByText("Nothing coming up")).toBeInTheDocument();
});
