import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Goal, GoalChoice, GoalDetail, GoalLink } from "../api/goals";
import { GoalsOf, TopGoals, WithoutGoal } from "../components/GoalStatus";
import { progressText, statusOf } from "../lib/goals";
import { ACCOUNT } from "../test/accounts";
import { choose } from "../test/choose";
import { fakeApi, show } from "../test/render";
import { GoalPage } from "./GoalPage";
import { GoalsPage } from "./GoalsPage";

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const HOUSE: Goal & { id: string } = {
  id: "house",
  kind: "HOUSE",
  name: "Flat",
  target_amount: "1000000.00",
  target_date: "2099-01-31",
  inflation: "6.000000",
  monthly: "0.00",
  monthly_in: "DEBT",
  priced_on: "2026-01-31",
  done_on: null,
  status: "BEHIND",
  is_due: false,
  target: "1300000.00",
  now: "250000.00",
  each_month: "5000.00",
  expected: "650000.00",
  low: "600000.00",
  high: "700000.00",
  reached: "0.500000",
  more_each_month: "4500.00",
  enough_on: "2099-06-30",
  sold: 0,
};
const TRIP: Goal & { id: string } = { ...HOUSE, id: "trip", kind: "TRAVEL", name: "Japan", status: "ON_TRACK", expected: "1400000.00" };
const CAR: Goal & { id: string } = { ...HOUSE, id: "car", kind: "VEHICLE", name: "Car", status: "DONE", done_on: "2026-01-31" };

const FUND: GoalLink = {
  id: "link",
  asset_type: "MUTUAL_FUND",
  ref: "100",
  name: "Alpha Fund",
  detail: "Flexi Cap",
  share: "60.000000",
  amount: null,
  counts_regular: true,
  value: "250000.00",
  each_month: "5000.00",
  rate: "10",
  rate_is_own: false,
  matures_on: null,
  is_gone: false,
  sold: null,
};
const DETAIL: GoalDetail = {
  ...HOUSE,
  links: [FUND],
  points: [
    { date: "2026-01-31", low: 250000, expected: 250000, high: 250000, target: 1000000 },
    { date: "2099-01-31", low: 600000, expected: 650000, high: 700000, target: 1300000 },
  ],
  past: { index: "Nifty 50", years: 5, low: -0.012, middle: 0.12, high: 0.25, since: "2006-04-03" },
};
const CHOICE: GoalChoice = {
  asset_type: "MUTUAL_FUND",
  ref: "100",
  name: "Alpha Fund",
  detail: "Flexi Cap",
  value: "250000.00",
  each_month: "5000.00",
  returns: "SHARES",
  free_share: "60.000000",
  free_amount: null,
};
const SAVINGS: GoalChoice = {
  ...CHOICE,
  asset_type: "ACCOUNT",
  ref: "1",
  name: "HDFC",
  detail: "Account",
  value: "40000.00",
  each_month: "0.00",
  returns: "CASH",
  free_share: null,
  free_amount: "40000.00",
};
const TAKEN: GoalChoice = { ...CHOICE, ref: "200", name: "Beta Fund", free_share: "0.000000" };
const LIST = { total: 3, items: [HOUSE, TRIP, CAR], running: 2, on_track: 1, more_each_month: "4500.00", invested: "400000.00", without_goal: "100000.00" };
const RETURNS = {
  shares: "10.00",
  debt: "6.50",
  gold: "6.00",
  cash: "3.00",
  other: "6.00",
  spread: { SHARES: 4, DEBT: 1, GOLD: 3, CASH: 0.5, OTHER: 2 },
  usual: { SHARES: 10, DEBT: 6.5, GOLD: 6, CASH: 3, OTHER: 6 },
};

const answers = (more = {}) => ({
  "GET /goals": LIST,
  "GET /goals/house": DETAIL,
  "GET /goals/choices": { total: 3, items: [CHOICE, SAVINGS, TAKEN] },
  "GET /goals/returns": RETURNS,
  "GET /accounts": [ACCOUNT],
  "POST /goals/preview": { ...HOUSE, id: null },
  "POST /goals": DETAIL,
  "PUT /goals/house": null,
  "PUT /goals/order": null,
  "PUT /goals/house/done": null,
  "PUT /goals/returns": null,
  "DELETE /goals/house": null,
  "POST /goals/links/link/sold": null,
  ...more,
});

function showGoal(more = {}) {
  const sent = fakeApi(answers(more));
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      <MemoryRouter initialEntries={["/goals/house"]}>
        <Routes>
          <Route path="/goals" element={<p>The list</p>} />
          <Route path="/goals/:id" element={<GoalPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return sent;
}

// ---------- Words ----------

test("says what would close the gap: more money or a later date", () => {
  expect(progressText(HOUSE)).toBe("₹6,50,000 is missing. ₹4,500 more each month closes the gap, or the same money is enough by Jun 2099.");
  expect(progressText({ ...HOUSE, enough_on: null })).toBe("₹6,50,000 is missing. ₹4,500 more each month closes the gap.");
  expect(progressText({ ...HOUSE, more_each_month: null })).toBe("₹6,50,000 is missing. The same money is enough by Jun 2099.");
  expect(progressText({ ...HOUSE, more_each_month: null, enough_on: null })).toBe("₹6,50,000 is missing.");
});

test("a goal on track, without anything, reached and done", () => {
  expect(progressText(TRIP)).toBe("₹14,00,000 expected by then, and ₹13,00,000 is needed.");
  expect(progressText({ ...HOUSE, status: "NOTHING_LINKED" })).toBe("It takes ₹4,500 each month from now on to get there.");
  expect(progressText(CAR)).toBe("Finished on 31 Jan 2026.");
  expect(progressText({ ...HOUSE, is_due: true })).toBe("₹2,50,000 of the ₹13,00,000 is there.");
});

test.each([
  ["ON_TRACK", false, "On track"],
  ["NEARLY", false, "A little behind"],
  ["BEHIND", false, "Behind"],
  ["NOTHING_LINKED", false, "Nothing counts yet"],
  ["ON_TRACK", true, "Reached"],
  ["NEARLY", true, "Date has passed"],
  ["DONE", true, "Done"],
] as const)("the status %s (due: %s) reads %s", (status, is_due, words) => {
  expect(statusOf({ status, is_due }).text).toBe(words);
});

// ---------- The list ----------

const cardOf = async (name: string) => (await screen.findByRole("link", { name })).closest("li")!;

test("the list shows where each goal stands and what has no goal", async () => {
  fakeApi(answers());
  show(<GoalsPage />);
  expect(within(await cardOf("Flat")).getByText("Behind")).toBeInTheDocument();
  expect(within(await cardOf("Japan")).getByText("On track")).toBeInTheDocument();
  expect(screen.getByText("1 of 2")).toBeInTheDocument();
  expect(screen.getByText("₹1,00,000")).toBeInTheDocument();
  expect(screen.getByText("25% of what you have invested")).toBeInTheDocument();
});

test("a goal moves up and down among the open ones", async () => {
  const sent = fakeApi(answers());
  show(<GoalsPage />);
  await userEvent.click(within(await cardOf("Flat")).getByRole("button", { name: /Flat/ }));
  expect(screen.queryByRole("menuitem", { name: /Move up/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("menuitem", { name: /Move down/ }));
  await waitFor(() => expect(sent.find((item) => item.call === "PUT /goals/order")?.body).toEqual({ ids: ["trip", "house"] }));
});

test("a finished goal can be opened again but not moved", async () => {
  const sent = fakeApi(answers({ "PUT /goals/car/done": null }));
  show(<GoalsPage />);
  await userEvent.click(within(await cardOf("Car")).getByRole("button", { name: /Car/ }));
  expect(screen.queryByRole("menuitem", { name: /Move/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("menuitem", { name: /Open again/ }));
  await waitFor(() => expect(sent.find((item) => item.call === "PUT /goals/car/done")?.body).toEqual({ done: false }));
});

test("without goals the page explains how to begin", async () => {
  fakeApi(answers({ "GET /goals": { ...LIST, total: 0, items: [], running: 0 } }));
  show(<GoalsPage />);
  expect(await screen.findByText("Give your money something to work for")).toBeInTheDocument();
});

test("the expected returns can be changed and set back", async () => {
  const sent = fakeApi(answers());
  show(<GoalsPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Expected returns" }));
  const shares = await screen.findByLabelText(/Shares and equity funds/);
  await userEvent.clear(shares);
  await userEvent.type(shares, "12");
  await userEvent.click(screen.getByRole("button", { name: "Use Kosh's values" }));
  expect(shares).toHaveValue("10");
  await userEvent.clear(shares);
  await userEvent.type(shares, "9");
  await userEvent.click(screen.getByRole("button", { name: "Save returns" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /goals/returns")?.body).toEqual({
      shares: "9",
      debt: "6.5",
      gold: "6",
      cash: "3",
      other: "6",
    }),
  );
});

// ---------- The form ----------

async function fillTarget(kind = "House") {
  await userEvent.click(await screen.findByRole("button", { name: "Add goal" }));
  const form = await screen.findByRole("dialog");
  await choose(within(form).getByLabelText(/What is it for/), kind);
  await userEvent.type(within(form).getByLabelText(/^Amount/), "1000000");
  await userEvent.type(within(form).getByLabelText(/Needed on/), "2099-01-31");
  return within(form);
}

test("a goal in three steps, with the result before it is saved", async () => {
  const sent = fakeApi(answers());
  show(<GoalsPage />);
  const form = await fillTarget();
  expect(form.getByLabelText(/^Name/)).toHaveValue("House"); // named after its kind until the user names it
  await userEvent.click(form.getByRole("button", { name: "Continue" }));

  await userEvent.click(await form.findByRole("checkbox", { name: /Alpha Fund/ }));
  expect(form.getByLabelText(/Share that counts/)).toHaveValue("60"); // what is still free
  expect(form.getByRole("checkbox", { name: /SIPs and payments/ })).toBeChecked();
  await userEvent.click(form.getByRole("checkbox", { name: /HDFC/ }));
  expect(form.getByLabelText(/Amount that counts/)).toHaveValue("40,000");
  expect(form.getByRole("checkbox", { name: /Beta Fund/ })).toBeDisabled();
  await userEvent.click(form.getByRole("button", { name: "Continue" }));

  await userEvent.type(form.getByLabelText(/Other money each month/), "2000");
  expect(await form.findByText("Behind")).toBeInTheDocument();
  expect(form.getByText(/₹4,500 more each month closes the gap/)).toBeInTheDocument();
  await waitFor(() => expect(sent.filter((item) => item.call === "POST /goals/preview").at(-1)?.body.monthly).toBe("2000"));
  expect(sent.some((item) => item.call === "POST /goals")).toBe(false);

  await userEvent.click(form.getByRole("button", { name: "Save goal" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /goals")?.body).toEqual({
      kind: "HOUSE",
      name: "House",
      target_amount: "1000000",
      target_date: "2099-01-31",
      inflation: "6",
      monthly: "2000",
      monthly_in: "SHARES", // the kind of the largest investment that counts
      links: [
        { asset_type: "MUTUAL_FUND", ref: "100", share: "60", amount: null, counts_regular: true },
        { asset_type: "ACCOUNT", ref: "1", share: null, amount: "40000", counts_regular: true },
      ],
    }),
  );
});

test("more than what is free is refused before the next step", async () => {
  fakeApi(answers());
  show(<GoalsPage />);
  const form = await fillTarget();
  await userEvent.click(form.getByRole("button", { name: "Continue" }));
  await userEvent.click(await form.findByRole("checkbox", { name: /Alpha Fund/ }));
  const share = form.getByLabelText(/Share that counts/);
  await userEvent.clear(share);
  await userEvent.type(share, "61");
  await userEvent.tab();
  expect(share).toBeInvalid();
});

test("the amount of a loan doesn't rise with prices", async () => {
  fakeApi(answers());
  show(<GoalsPage />);
  const form = await fillTarget("Paying off a loan");
  expect(form.getByLabelText(/Prices rise by/)).toHaveValue("0");
});

// ---------- One goal ----------

test("a goal shows what counts for it and what an index did in as many years", async () => {
  showGoal();
  expect(await screen.findByRole("heading", { name: "Flat" })).toBeInTheDocument();
  const row = (await screen.findByRole("link", { name: "Alpha Fund" })).closest("tr")!;
  expect(row).toHaveTextContent("60%");
  expect(row).toHaveTextContent("₹2,50,000");
  expect(screen.getByText(/In every period of 5 years since 3 Apr 2006/)).toHaveTextContent(
    "a Nifty 50 index fund brought between −1.2% and 25% a year. The middle was 12%.",
  );
  expect(screen.queryByText(/Say where the money went/)).not.toBeInTheDocument();
});

test("after a sale it asks where the money went", async () => {
  const sent = showGoal({ "GET /goals/house": { ...DETAIL, links: [{ ...FUND, sold: "12000.00" }] } });
  await userEvent.click(await screen.findByRole("button", { name: "Say where the money went" }));
  const form = within(await screen.findByRole("dialog"));
  expect(form.getByText("₹12,000 from Alpha Fund counted for this goal.")).toBeInTheDocument();
  await waitFor(() => expect(form.getByLabelText(/It is now/)).toHaveTextContent("In HDFC"));
  await choose(form.getByLabelText(/It is now/), "Spent");
  await userEvent.click(form.getByRole("button", { name: "Save answer" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /goals/links/link/sold")?.body).toEqual({ account_id: null }));
});

test("a deposit that matures after the goal is pointed out", async () => {
  const deposit = { ...FUND, id: "fd", asset_type: "INVESTMENT", ref: "fd", name: "SBI FD", matures_on: "2099-12-31" };
  showGoal({ "GET /goals/house": { ...DETAIL, links: [deposit] } });
  expect(await screen.findByText(/SBI FD matures on 31 Dec 2099, after the goal/)).toBeInTheDocument();
});

test("editing keeps what was saved", async () => {
  const sent = showGoal();
  await screen.findByRole("link", { name: "Alpha Fund" });
  await userEvent.click(screen.getByRole("button", { name: "Edit goal" }));
  const form = within(await screen.findByRole("dialog"));
  const name = form.getByLabelText(/^Name/);
  await userEvent.clear(name);
  await userEvent.type(name, "Flat in Pune");
  await userEvent.click(form.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /goals/house")?.body).toMatchObject({
      name: "Flat in Pune",
      target_amount: "1000000",
      monthly_in: "DEBT",
      links: [{ asset_type: "MUTUAL_FUND", ref: "100", share: "60", counts_regular: true }],
    }),
  );
});

test("a goal can be finished", async () => {
  const sent = showGoal();
  await userEvent.click(await screen.findByText("Finish or delete"));
  await userEvent.click(screen.getByRole("button", { name: "Mark as done" }));
  await waitFor(() => expect(sent.find((item) => item.call === "PUT /goals/house/done")?.body).toEqual({ done: true }));
});

// ---------- On other pages ----------

test("a fund names its goals, and says nothing without any", async () => {
  fakeApi({ "GET /goals/of": [{ id: "house", name: "Flat", kind: "HOUSE", share: "60.000000" }] });
  const { unmount } = show(<GoalsOf assetType="MUTUAL_FUND" refId="100" />);
  expect(await screen.findByRole("link", { name: "Flat, 60%" })).toHaveAttribute("href", "/goals/house");
  unmount();
  const sent = fakeApi({ "GET /goals/of": [] });
  show(<GoalsOf assetType="MUTUAL_FUND" refId="200" />);
  await waitFor(() => expect(sent).toHaveLength(1));
  await waitFor(() => expect(screen.queryByText("Counts for")).not.toBeInTheDocument());
});

test("the dashboard names goals and their state, but no amounts", async () => {
  fakeApi(answers());
  show(<TopGoals />);
  const card = (await screen.findByRole("link", { name: "Flat" })).closest("section")!;
  expect(card).toHaveTextContent("Behind");
  expect(card).not.toHaveTextContent("₹");
});

test("the portfolio says how much has no goal, once there are goals", async () => {
  fakeApi(answers());
  const { unmount } = show(<WithoutGoal />);
  expect(await screen.findByText("₹1,00,000 counts for no goal yet")).toBeInTheDocument();
  unmount();
  const sent = fakeApi(answers({ "GET /goals": { ...LIST, total: 0, items: [] } }));
  show(<WithoutGoal />);
  await waitFor(() => expect(sent).toHaveLength(1));
  await waitFor(() => expect(screen.queryByText(/no goal/)).not.toBeInTheDocument());
});
