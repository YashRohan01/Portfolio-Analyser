import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Family, FamilyState } from "../api/family";
import { HOLD_TIME } from "../components/HoldButton";
import { fakeApi, show } from "../test/render";
import { FamilyPage } from "./FamilyPage";

beforeEach(() => sessionStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const ASHA = { id: "m-asha", name: "Asha Sharma", username: "asha", role: "OWNER" as const, joined_on: "2024-01-01", is_you: true };
const RAVI = { id: "m-ravi", name: "Ravi Sharma", username: "ravi", role: "MEMBER" as const, joined_on: "2024-01-05", is_you: false };
const FAMILY: Family = { id: "f", name: "The Sharmas", is_owner: true, members: [ASHA, RAVI], invites: [] };
const totals = (value: string) => ({
  invested: "3000.00",
  value,
  unrealised_gain: "0",
  realised_gain: "0",
  income: "0",
  total_gain: "2300.00",
  gain_ratio: "0.76",
  yearly_return: 0.12,
});
const holding = (name: string, more: object) => ({
  asset_type: "MUTUAL_FUND",
  ref: "100",
  name,
  category: "Flexi Cap Fund",
  issuer: null,
  units: "150",
  price: "30",
  price_date: "2024-01-31",
  invested: "2000",
  value: "4500",
  total_gain: "2500",
  gain_ratio: "1.25",
  yearly_return: 0.3,
  share: "0.85",
  is_open: true,
  ...more,
});
const by = (member: typeof ASHA | typeof RAVI, value: string) => ({ member_id: member.id, name: member.name, units: "1", invested: "1", value });
const DEPOSIT = { asset_type: "INVESTMENT", ref: null, name: "HDFC deposit", value: "400", share: "0.07", holders: [by(RAVI, "400")] };
const state = (family: Family | null, more: Partial<FamilyState> = {}): FamilyState => ({
  family,
  invites_waiting: 0,
  email_ready: true,
  ...more,
});
const api = (family: Family | null = FAMILY, more: Record<string, unknown> = {}) =>
  fakeApi({
    "GET /family": state(family),
    "GET /family/summary": {
      total: totals("5300.00"),
      by_asset_type: { MUTUAL_FUND: totals("4500") },
      holding_count: 3,
      members: [
        { member_id: ASHA.id, name: ASHA.name, is_you: true, holding_count: 1, share: "0.566", totals: totals("3000.00") },
        { member_id: RAVI.id, name: RAVI.name, is_you: false, holding_count: 3, share: "0.434", totals: totals("2300.00") },
      ],
    },
    "GET /family/holdings": {
      total: 3,
      held: 3,
      categories: ["Flexi Cap Fund"],
      items: [holding("Alpha Fund", { holders: [by(ASHA, "3000"), by(RAVI, "1500")] }), holding("", DEPOSIT), holding("", DEPOSIT)],
    },
    "GET /family/allocation": { asset_type: [], category: [], issuer: [], holding: [] },
    "GET /family/timeline": { points: [], benchmarks: [], period: null },
    ...more,
  });
const openTab = async (name: RegExp) => userEvent.click(await screen.findByRole("tab", { name }));

test("without a family it says how to start one, and starts it", async () => {
  const sent = api(null, { "POST /family": state({ ...FAMILY, members: [ASHA] }) });
  show(<FamilyPage />);
  expect(await screen.findByText("See what your family owns together")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Invite" })).not.toBeInTheDocument();
  await userEvent.type(screen.getByRole("textbox", { name: "Name of the family" }), " The Sharmas ");
  await userEvent.click(screen.getByRole("button", { name: "Start family" }));
  await waitFor(() => expect(sent.find(({ call }) => call === "POST /family")?.body).toEqual({ name: "The Sharmas" }));
});

test("an invite that waits is mentioned, without saying who sent it", async () => {
  api(null, { "GET /family": state(null, { invites_waiting: 1 }) });
  show(<FamilyPage />);
  expect(await screen.findByText(/You have an invite to a family\. Open the link in the email/)).toBeInTheDocument();
});

test("the overview adds everybody up and shows each person", async () => {
  api();
  show(<FamilyPage />);
  expect(await screen.findByText("₹5,300")).toBeInTheDocument();
  expect(screen.getByText("3 holdings of 2 people")).toBeInTheDocument();
  const people = screen.getByRole("heading", { name: "Each person" }).closest("section")!;
  expect(within(people).getByText("Asha Sharma (you)")).toBeInTheDocument();
  expect(within(people).getByText("₹2,300")).toBeInTheDocument();
});

test("a shared fund says who holds how much, and only funds and stocks have a link", async () => {
  api();
  show(<FamilyPage />);
  await openTab(/Holdings/);
  const row = (await screen.findByRole("link", { name: "Alpha Fund" })).closest("tr")!;
  expect(within(row).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Asha Sharma ₹3,000", "Ravi Sharma ₹1,500"]);
  expect(screen.getAllByText("HDFC deposit")).toHaveLength(2); // two of the same name stay two
  expect(screen.queryByRole("link", { name: "HDFC deposit" })).not.toBeInTheDocument();
});

test("the privacy tab holds the own choices, without the choice of a person", async () => {
  api(FAMILY, { "GET /family/privacy": { total: 0, held: 0, kinds: [], shown: "0", hidden: "0", left_out: "0", items: [] } });
  show(<FamilyPage />);
  await openTab(/Privacy/);
  expect(await screen.findByText("You decide what your family sees")).toBeInTheDocument();
  expect(screen.queryByLabelText("Show")).not.toBeInTheDocument();
});

test("what somebody hides has an amount and no link", async () => {
  const hidden = { asset_type: "PRIVATE", ref: null, category: "Private", value: "700", units: null, price: null, holders: [by(RAVI, "700")] };
  api(FAMILY, { "GET /family/holdings": { total: 1, held: 1, categories: ["Private"], items: [holding("Private investments", hidden)] } });
  show(<FamilyPage />);
  await openTab(/Holdings/);
  expect(await screen.findByText("Private investments")).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Private investments" })).not.toBeInTheDocument();
});

test("picking one person asks for their holdings only", async () => {
  const sent = api();
  show(<FamilyPage />);
  await userEvent.click(await screen.findByLabelText("Show"));
  await userEvent.click(screen.getByRole("option", { name: "Ravi Sharma" }));
  for (const path of ["summary", "holdings", "allocation", "timeline"])
    await waitFor(() => expect(sent.filter(({ call }) => call === `GET /family/${path}`).at(-1)?.url).toContain("member=m-ravi"));
});

test("inviting finds the person first and then sends the invite", async () => {
  const sent = api(FAMILY, {
    "POST /family/people/search": { name: "Meera", who: "meera" },
    "POST /family/invites": { id: "i", who: "meera", sent_on: "2024-01-31", expires_on: "2024-02-07", is_expired: false, is_emailed: true },
  });
  show(<FamilyPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Invite" }));
  await userEvent.type(screen.getByLabelText("Username or email"), "meera");
  await userEvent.click(screen.getByRole("button", { name: "Find" }));
  expect(await screen.findByText("Meera")).toBeInTheDocument();
  expect(sent.some(({ call }) => call === "POST /family/invites")).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Send invite" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(sent.find(({ call }) => call === "POST /family/invites")?.body).toEqual({ who: "meera" });
});

test("somebody who is not on Kosh can't be invited", async () => {
  const detail = "Nobody on Kosh has this username or email.";
  api(FAMILY, { "POST /family/people/search": () => new Response(JSON.stringify({ detail }), { status: 404 }) });
  show(<FamilyPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Invite" }));
  await userEvent.type(screen.getByLabelText("Username or email"), "nobody@example.com");
  await userEvent.click(screen.getByRole("button", { name: "Find" }));
  expect(await screen.findByText(detail)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Send invite" })).not.toBeInTheDocument();
});

test("an email that failed is not reported as sent", async () => {
  api(FAMILY, {
    "POST /family/people/search": { name: "Meera", who: "meera" },
    "POST /family/invites": { id: "i", who: "meera", sent_on: "2024-01-31", expires_on: "2024-02-07", is_expired: false, is_emailed: false },
  });
  show(<FamilyPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Invite" }));
  await userEvent.type(screen.getByLabelText("Username or email"), "meera");
  await userEvent.click(screen.getByRole("button", { name: "Find" }));
  await userEvent.click(await screen.findByRole("button", { name: "Send invite" }));
  expect(await screen.findByRole("dialog", { name: "The email was not sent" })).toBeInTheDocument();
});

const INVITE = { id: "i1", who: "meera@example.com", sent_on: "2024-01-31", expires_on: "2024-02-07", is_expired: false, is_emailed: true };

test("open invites say what they wait for and can be sent again", async () => {
  const sent = api({ ...FAMILY, invites: [INVITE, { ...INVITE, id: "i2", who: "late", is_expired: true }] }, { "POST /family/invites/i2/send": INVITE });
  show(<FamilyPage />);
  await openTab(/Members/);
  expect(screen.getByText(/^Waiting for an answer until/)).toBeInTheDocument();
  expect(screen.getByText(/Send it again for a new link/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Actions for the invite to late" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Send again" }));
  await waitFor(() => expect(sent.some(({ call }) => call === "POST /family/invites/i2/send")).toBe(true));
});

test("without email settings the owner is told where the link is", async () => {
  api(FAMILY, { "GET /family": state(FAMILY, { email_ready: false }) });
  show(<FamilyPage />);
  await openTab(/Members/);
  expect(screen.getByText(/Email is not set up on this server yet/)).toBeInTheDocument();
});

test("a member who doesn't run the family can only leave", async () => {
  const members = [{ ...ASHA, is_you: false }, { ...RAVI, is_you: true }];
  api({ ...FAMILY, is_owner: false, members });
  show(<FamilyPage />);
  await openTab(/Members/);
  expect(screen.queryByRole("button", { name: /Invite/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Actions for/ })).not.toBeInTheDocument();
  expect(screen.queryByText("Name of the family")).not.toBeInTheDocument();
  expect(screen.getByText("Hold to leave")).toBeInTheDocument();
});

test("leaving has to be held, and says what happens", async () => {
  const sent = api(FAMILY, { "DELETE /family/members/m-asha": null });
  show(<FamilyPage />);
  await openTab(/Members/);
  expect(screen.getByText(/Ravi Sharma then runs the family/)).toBeInTheDocument();
  const button = screen.getByText("Hold to leave").closest("button")!;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.pointerDown(button, { button: 0 });
  fireEvent.pointerUp(button);
  expect(sent.some(({ call }) => call.startsWith("DELETE"))).toBe(false);
  fireEvent.pointerDown(button, { button: 0 });
  await vi.advanceTimersByTimeAsync(HOLD_TIME + 50);
  await waitFor(() => expect(sent.some(({ call }) => call === "DELETE /family/members/m-asha")).toBe(true));
});
