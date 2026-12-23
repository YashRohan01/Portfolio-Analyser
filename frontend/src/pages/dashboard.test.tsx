import type { Id } from "../api/client";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ACCOUNT } from "../test/accounts";
import { choose } from "../test/choose";
import { fakeApi, show } from "../test/render";
import { periodDates } from "../lib/range";
import { DashboardPage } from "./DashboardPage";

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const KOTAK = { ...ACCOUNT, name: "Kotak", balance: "9000" };
const ZEN = { ...ACCOUNT, id: "2", type: "CREDIT_CARD" as const, name: "Zen", balance: "-2500" };
const OLD = { ...ACCOUNT, id: "3", name: "Old", closed_on: "2024-01-01" };
const entry = (id: Id, values: object) => ({
  id,
  kind: "EXPENSE",
  account_id: "1",
  account_name: "Kotak",
  to_account_id: null,
  to_account_name: null,
  entry_date: "2024-03-02",
  amount: "450",
  payee: "Swiggy",
  category_id: "1",
  category_name: "Food",
  note: null,
  ...values,
});
const PLANS = Array.from({ length: 7 }, (_, index) => ({
  kind: index > 1 ? "SIP" : index ? "PAYMENT" : "EMI",
  name: `Plan ${index}`,
  on: "2099-01-01",
  amount: "500",
  ref: String(index),
  account_id: "1",
  account_name: "Kotak",
}));
const API = {
  "GET /accounts": [KOTAK, ZEN, OLD],
  "GET /accounts/trend": (_: unknown, url: URL) => {
    const isCard = url.searchParams.getAll("account_id").join() === "2";
    const now = isCard ? "-2500" : "9000";
    return {
      points: [{ date: "2024-03-01", balance: Number(now) }],
      now,
      before: isCard ? "-2000" : "8000",
      added: "0",
      change: isCard ? "-500" : "1000",
    };
  },
  "GET /accounts/planned": { total: 7, items: PLANS, month: "3500" },
  "GET /entries/spending": {
    total: "1200",
    previous: "1000",
    by_category: [
      { ref: "1", name: "Food", amount: "900", share: 0.75, previous: "600" },
      { ref: "2", name: "Travel", amount: "300", share: 0.25, previous: "400" },
    ],
  },
  "GET /entries": {
    total: 2,
    items: [
      entry("1", { note: "dinner" }),
      entry("2", { kind: "INCOME", payee: "Acme", category_id: null, category_name: "Salary", amount: "95000" }),
    ],
  },
  "GET /categories": [{ id: "1", key: "FOOD", parent_id: null, kind: "EXPENSE", name: "Food", is_hidden: false }],
  "GET /voice": { enabled: true, max_seconds: 30, sent_to: ["Groq"] },
};

test("the dashboard is about the money in the accounts, and nothing on it is about holdings", async () => {
  const sent = fakeApi(API);
  show(<DashboardPage />);
  expect(await screen.findByText("₹9,000", { selector: ".big-figure strong" })).toBeInTheDocument();
  expect(screen.getByText(/^₹1,000 more than on .*\+12\.5%$/)).toBeInTheDocument();
  expect(screen.getByText(/You owe ₹2,500 on cards$/)).toBeInTheDocument();
  expect(await screen.findByText("20% more than the period before")).toBeInTheDocument();
  expect(screen.getByText("50% more")).toBeInTheDocument(); // the largest category, in the ring
  expect(screen.getByText("−₹450.00")).toBeInTheDocument();
  expect(screen.getByText("+₹95,000.00")).toBeInTheDocument();
  expect(screen.getByText("“dinner”")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add transaction" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Old/ })).not.toBeInTheDocument();
  expect(sent.some((item) => item.call.includes("/portfolio"))).toBe(false);
});

test("ticking an account changes every card", async () => {
  const sent = fakeApi(API);
  show(<DashboardPage />);
  const zen = await screen.findByRole("button", { name: /^Zen/ });
  await userEvent.click(zen);
  expect(zen).toHaveAttribute("aria-pressed", "true");
  expect(await screen.findByRole("heading", { name: "Owed on cards" })).toBeInTheDocument();
  expect(await screen.findByText(/^₹500 more than on .*\+25%$/)).toHaveClass("down"); // more debt is not good
  for (const call of ["GET /accounts/trend", "GET /accounts/planned", "GET /entries/spending", "GET /entries"]) {
    await waitFor(() => expect(sent.filter((item) => item.call === call).at(-1)?.url).toMatch(/account_id=2(&|$)/));
  }
  expect(screen.getByRole("link", { name: "Show more" })).toHaveAttribute("href", "/spending?account=2");
  await userEvent.click(screen.getByRole("button", { name: "Show all accounts" }));
  expect(zen).toHaveAttribute("aria-pressed", "false");
});

test("each graph has its own time frame, and the last records are always the newest", async () => {
  const sent = fakeApi(API);
  show(<DashboardPage />);
  const card = async (name: string) => within((await screen.findByRole("heading", { name })).closest("section")!);
  const periodOf = async (name: string) => (await card(name)).getByLabelText("Period");
  const last = (call: string) => sent.filter((item) => item.call === call).at(-1)?.url;
  await choose(await periodOf("Balance"), "This year");
  await waitFor(() => expect(last("GET /accounts/trend")).toMatch(/since=\d{4}-01-01/));
  expect(await periodOf("Expenses")).toHaveTextContent("Last 30 days");
  expect(last("GET /entries/spending")).not.toMatch(/since=\d{4}-01-01/);
  await choose(await periodOf("Expenses"), "6 months");
  await waitFor(() => expect(last("GET /entries/spending")).toContain(`since=${periodDates("6M").since}`));
  expect(await periodOf("Balance")).toHaveTextContent("This year");
  expect((await card("Last records")).queryByLabelText("Period")).not.toBeInTheDocument();
  expect(last("GET /entries")).not.toContain("since");
});

test("the logo of the bank stands beside the name of the account", async () => {
  fakeApi({ ...API, "GET /accounts": [{ ...KOTAK, name: "Salary", bank: "Kotak Mahindra Bank" }, { ...ZEN, bank: null }] });
  show(<DashboardPage />);
  const account = await screen.findByRole("button", { name: /^Salary/ });
  expect(account.querySelector(".logo img")).toHaveAttribute("src", expect.stringContaining("/kkbk/symbol.svg"));
  expect(screen.getByRole("button", { name: /^Zen/ }).querySelector(".logo")).toHaveTextContent("ZE");
});

test("planned payments start short and say what the next 30 days take", async () => {
  fakeApi(API);
  show(<DashboardPage />);
  const card = (await screen.findByRole("heading", { name: "Upcoming planned payments" })).closest("section")!;
  expect(await within(card).findByText("₹3,500 in the next 30 days")).toBeInTheDocument();
  expect(within(card).queryByText("Plan 5")).not.toBeInTheDocument();
  await userEvent.click(within(card).getByRole("button", { name: "Show 2 more" }));
  expect(within(card).getByRole("link", { name: "Plan 6" })).toHaveAttribute("href", "/sips/6");
});

test("a planned payment has the logo of its company, or a picture of what it is for", async () => {
  const plan = (kind: string, name: string, more = {}) => ({ ...PLANS[0], kind, name, ref: name, ...more });
  const items = [
    plan("SIP", "Tata Silver ETF", { issuer: "Tata Silver ETF" }),
    plan("SIP", "Motilal Oswal BSE Enhanced Value Index Fund", { issuer: "Motilal Oswal Mutual Fund" }),
    plan("EMI", "Home loan", { issuer: "State Bank of India" }),
    plan("PAYMENT", "Netflix"),
    plan("PAYMENT", "Flat", { category_id: "9" }),
  ];
  fakeApi({
    ...API,
    "GET /accounts/planned": { total: 5, items, month: "0" },
    "GET /categories": [{ id: "9", parent_id: null, key: "RENT", kind: "EXPENSE", name: "Rent", is_hidden: false }],
    "GET /logos/source": { client_id: "id" },
  });
  show(<DashboardPage />);
  const logo = async (name: string) => (await screen.findByRole("link", { name })).closest("li")!.querySelector(".logo")!;
  const picture = async (name: string) => (await logo(name)).querySelector("img")?.getAttribute("src");
  expect(await picture("Tata Silver ETF")).toContain("/tata/default.svg");
  await waitFor(async () => expect(await picture("Motilal Oswal BSE Enhanced Value Index Fund")).toContain("/domain/motilaloswalmf.com/"));
  expect(await picture("Home loan")).toContain("/sbin/symbol.svg");
  expect(await picture("Netflix")).toContain("/netflix/default.svg");
  await waitFor(async () => expect((await logo("Flat")).querySelector(".lucide-key-round")).toBeInTheDocument());
});

test("without an account it says how to start", async () => {
  fakeApi({ ...API, "GET /accounts": [OLD] });
  show(<DashboardPage />);
  expect(await screen.findByText("Start with the accounts you pay from")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add account" }));
  expect(screen.getByRole("dialog", { name: "Add account" })).toBeInTheDocument();
});
