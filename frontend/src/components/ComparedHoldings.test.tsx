import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { useState } from "react";
import { fakeApi, show } from "../test/render";
import { ComparedHoldings } from "./ComparedHoldings";
import { Performance } from "./Performance";

afterEach(() => vi.unstubAllGlobals());

const period = { start: "2024-01-01", end: "2024-01-31", start_value: "0", end_value: "1800", added: "600", gain: "1200", gain_ratio: "2" };
const line = (name: string, ref: string, values: object) => ({
  name,
  ref,
  asset_type: "MUTUAL_FUND",
  points: [
    { date: "2024-01-01", value: 600, gain: 0 },
    { date: "2024-01-31", value: 1800, gain: 2 },
  ],
  period,
  ...values,
});
const API = {
  "GET /portfolio/timeline": { points: [], benchmarks: [], period: null },
  "GET /portfolio/timeline/compare": [line("Alpha", "1", {}), line("Beta", "2", { period: null })],
};
const HOLDINGS = ["MUTUAL_FUND:1", "MUTUAL_FUND:2"];

test("several holdings are compared by gain first, and by worth when asked", async () => {
  const sent = fakeApi(API);
  show(<ComparedHoldings holdings={HOLDINGS} period={{ since: "2024-01-01" }} />);
  await userEvent.click(await screen.findByRole("button", { name: "Show table" }));
  const graph = within(screen.getByRole("figure", { name: "Gain of each holding on what it cost" }));
  expect(graph.getAllByText("+200.0%")).toHaveLength(2);
  const url = new URL(sent.find((item) => item.call.endsWith("/compare"))!.url, "http://x");
  expect([url.searchParams.getAll("holding"), url.searchParams.get("since")]).toEqual([HOLDINGS, "2024-01-01"]);
  expect(screen.getByText("+₹1,200").closest("td")).toHaveClass("up");
  await userEvent.click(screen.getByRole("button", { name: "Worth in ₹" }));
  expect(within(screen.getByRole("figure", { name: "Worth of each holding" })).getAllByText("₹1,800")).toHaveLength(2);
});

test("the time frame stays when the graph changes to several holdings", async () => {
  const sent = fakeApi(API);
  function Graph() {
    const [many, setMany] = useState(false);
    return (
      <Performance
        title="Graph"
        instead={many ? (period) => <ComparedHoldings holdings={HOLDINGS} period={period} /> : undefined}
        picker={<button onClick={() => setMany(true)}>Several</button>}
      />
    );
  }
  show(<Graph />);
  await userEvent.click(await screen.findByRole("button", { name: "6M" }));
  await waitFor(() => expect(sent.at(-1)?.url).toContain("since="));
  const since = /since=[\d-]+/.exec(sent.at(-1)!.url)![0];
  await userEvent.click(screen.getByRole("button", { name: "Several" }));
  await screen.findByText("Alpha", { selector: ".with-dot" });
  expect(sent.at(-1)?.url).toContain(`/compare?`);
  expect(sent.at(-1)?.url).toContain(since);
});
