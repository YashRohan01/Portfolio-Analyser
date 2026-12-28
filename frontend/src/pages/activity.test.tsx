import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import type { Activity, Place, UndoPlan } from "../api/activity";
import { Toasts } from "../components/Toasts";
import { placeLink } from "../lib/activityPlace";
import { fakeApi, show } from "../test/render";
import { ActivityPage } from "./ActivityPage";

const BOUGHT: Activity = {
  id: "a",
  about: "FUND",
  title: "Bought Flexi Cap Fund",
  detail: "₹1,000 · 10 January 2024",
  by_app: false,
  on: "2024-01-31T10:00:00Z",
  undone_on: null,
  can_undo: true,
  can_put_back: false,
  place: { page: "FUND", ref: "100", show: "t1", on: "2024-01-10" },
};
const SOLD = { ...BOUGHT, id: "b", title: "Sold Flexi Cap Fund" };
const BY_SIP = { ...BOUGHT, id: "c", about: "SIP" as const, title: "Your SIP bought Flexi Cap Fund", by_app: true, can_undo: false };
const GONE = { ...BOUGHT, id: "d", title: "Bought Small Cap Fund", undone_on: "2024-01-31T11:00:00Z", can_undo: false };
const UNDID = { ...BOUGHT, id: "e", about: "UNDO" as const, title: "Undid 1 action", detail: GONE.title, can_undo: false, can_put_back: true, place: null };
const PLAN: UndoPlan = { later_count: 0, later: [], problem: null, in_the_way: null };

const open = (items: Activity[], plan: unknown = PLAN) => {
  const sent = fakeApi({
    "GET /activity": { total: items.length, items },
    "POST /activity/undo/check": plan,
    "POST /activity/undo": { id: "z", count: 2 },
    "POST /activity/e/put-back": { id: "y", count: 1 },
  });
  show(
    <>
      <ActivityPage />
      <Toasts />
    </>,
  );
  return sent;
};
const tick = async (name: RegExp) => userEvent.click(await screen.findByRole("checkbox", { name }));
const button = (name: string | RegExp) => screen.getByRole("button", { name });

beforeEach(() => vi.unstubAllGlobals());

test("several actions are undone together after a look at what happens", async () => {
  const sent = open([BOUGHT, SOLD, BY_SIP, GONE, UNDID]);
  await tick(/Bought Flexi/);
  await tick(/Sold Flexi/);
  expect(screen.getByText("2 selected")).toBeVisible();
  await userEvent.click(button("Undo 2"));
  const dialog = await screen.findByRole("dialog", { name: "Undo 2 actions?" });
  expect(await within(dialog).findByText(/All your other records stay/)).toBeVisible();
  await userEvent.click(within(dialog).getByRole("button", { name: "Undo 2 actions" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent.find((item) => item.call === "POST /activity/undo")?.body).toEqual({ ids: ["a", "b"], later_count: 0 });
  expect(await screen.findByText(/^Undone\. /)).toBeVisible();
  expect(screen.getByText("Tick actions to undo them together")).toBeVisible();
});

test("only what the user did and still counts can be ticked", async () => {
  open([BOUGHT, BY_SIP, GONE, UNDID]);
  await screen.findByText(BOUGHT.title);
  expect(screen.getAllByRole("checkbox", { name: /^Select: / })).toHaveLength(1);
  expect(screen.getByText("By Kosh")).toBeVisible();
  expect(screen.getByText("Undone")).toBeVisible();
  expect(button("Undo")).toBeDisabled();
  await userEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
  expect(screen.getByText("1 selected")).toBeVisible();
});

test("later actions that go too are named and counted", async () => {
  const sent = open([BOUGHT, SOLD], { ...PLAN, later_count: 3, later: [SOLD] });
  await tick(/Bought Flexi/);
  await userEvent.click(button("Undo 1"));
  const dialog = await screen.findByRole("dialog");
  expect(await within(dialog).findByText("3 later actions used the same things, so they go too:")).toBeVisible();
  expect(within(dialog).getByRole("listitem")).toHaveTextContent(SOLD.title);
  expect(within(dialog).getByText("and 2 more")).toBeVisible();
  await userEvent.click(within(dialog).getByRole("button", { name: "Undo 4 actions" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /activity/undo")?.body.later_count).toBe(3));
});

test("a reason not to undo is said, and the button waits", async () => {
  open([BOUGHT], { ...PLAN, problem: "This would leave the sale on 15 Jan 2024 short." });
  await tick(/Bought Flexi/);
  await userEvent.click(button("Undo 1"));
  expect(await screen.findByRole("alert")).toHaveTextContent("This can't be undone yet. This would leave the sale on 15 Jan 2024 short.");
  expect(button("Undo 1 action")).toBeDisabled();
});

test("an undo can be put back", async () => {
  const sent = open([UNDID, GONE]);
  await userEvent.click(await screen.findByRole("button", { name: `Put back: ${GONE.title}` }));
  expect(await screen.findByText("Put back as it was")).toBeVisible();
  expect(sent.some((item) => item.call === "POST /activity/e/put-back")).toBe(true);
});

test("ticks on one page are kept on the next, and a hundred go at once", async () => {
  const many = Array.from({ length: 120 }, (_, index) => ({ ...BOUGHT, id: `${index}` }));
  fakeApi({
    "GET /activity": (_: unknown, url: URL) => {
      const offset = Number(url.searchParams.get("offset"));
      return { total: 120, items: many.slice(offset, offset + 30) };
    },
  });
  show(<ActivityPage />);
  for (const next of [31, 61, 91]) {
    await userEvent.click(await screen.findByRole("checkbox", { name: "Select all shown" }));
    await userEvent.click(button("Next"));
    await screen.findByText(new RegExp(`^${next} to`));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "Select all shown" })).not.toBeChecked());
  }
  expect(screen.getByText("90 selected")).toBeVisible();
  await userEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
  expect(screen.getByText("120 selected. Untick 20, because 100 can go at once")).toBeVisible();
  expect(button("Undo 120")).toBeDisabled();
});

test("an area asks only for its own actions, and an empty list teaches", async () => {
  const sent = open([]);
  expect(await screen.findByText("What you do from now on is listed here")).toBeVisible();
  await userEvent.click(button("Money"));
  expect(await screen.findByText("Nothing of this kind yet")).toBeVisible();
  expect(sent.at(-1)?.url).toContain("area=MONEY");
});

test("an action leads to where it happened, unless nothing is left of it", async () => {
  open([BOUGHT, { ...GONE, place: { page: "FUND", ref: "7", show: null, on: null } }, UNDID]);
  expect(await screen.findByRole("link", { name: /^Bought Flexi/ })).toHaveAttribute(
    "href",
    "/funds/100?tab=history&on=2024-01-10&show=t1",
  );
  expect(screen.getByRole("link", { name: /^Bought Small Cap/ })).toHaveAttribute("href", "/funds/7");
  expect(screen.getAllByRole("link")).toHaveLength(2);
});

test("each kind of place has its page", () => {
  const link = (page: Place["page"], ref: string | null = null, show: string | null = null) =>
    placeLink({ page, ref, show, on: show && "2024-01-10" });
  expect(link("PAYMENTS", null, "p1")).toBe("/transactions?kind=bank&on=2024-01-10&show=p1");
  expect(link("STOCK", "M&M.NS", "s1")).toBe("/stocks/M%26M.NS?tab=mine&on=2024-01-10&show=s1");
  expect(link("SIP", "abc")).toBe("/sips/abc");
  expect(link("LOANS")).toBe("/wealth");
});
