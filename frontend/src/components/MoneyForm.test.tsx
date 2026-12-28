import type { Id } from "../api/client";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Account } from "../api/accounts";
import { saveTurn } from "../lib/turn";
import { timeNow } from "../lib/format";
import { fakeApi, show } from "../test/render";
import { MoneyForm } from "./MoneyForm";
import { choose, offered } from "../test/choose";

const account = (id: Id, name: string, more: Partial<Account> = {}): Account => ({
  id,
  name,
  type: "SAVINGS",
  bank: null,
  color: "#3E63DD",
  last4: null,
  upi_ids: [],
  opening_balance: "0",
  opened_on: "2024-01-01",
  low_balance: null,
  credit_limit: null,
  statement_day: null,
  due_day: null,
  card_shows: "OWED",
  closed_on: null,
  balance: "3200.00",
  available: "3200.00",
  next_due: null,
  is_low: false,
  last_used: false,
  ...more,
});

const CATEGORIES = [
  { id: "1", key: "FOOD", parent_id: null, name: "Food", is_hidden: false },
  { id: "2", key: "HOME", parent_id: null, name: "Home", is_hidden: false },
  { id: "3", key: "TAXES", parent_id: null, name: "Taxes", is_hidden: true },
  { id: "4", key: "SALARY", parent_id: null, name: "Salary", is_hidden: false },
];

const answers = (more: Record<string, unknown> = {}) => ({
  "GET /accounts": [account("1", "HDFC"), account("2", "ICICI", { last_used: true }), account("3", "Old", { closed_on: "2024-01-01" })],
  "GET /categories": CATEGORIES,
  "GET /entries/payees": [],
  "GET /categories/suggestion": { category_id: null, reason: "UNKNOWN", options: [] },
  "POST /entries/check": [],
  "POST /entries": { id: "1" },
  ...more,
});

beforeEach(() => saveTurn.reset());
afterEach(() => vi.unstubAllGlobals());

const fill = async (payee: string, amount = "450") => {
  await userEvent.type(await screen.findByLabelText("Amount (₹)"), amount);
  await userEvent.type(screen.getByLabelText("Paid to"), payee);
};
const posted = (sent: ReturnType<typeof fakeApi>) => sent.find((item) => item.call === "POST /entries")?.body;

test("starts on the account used last and leaves out closed ones", async () => {
  fakeApi(answers());
  show(<MoneyForm onClose={vi.fn()} />);
  expect(await screen.findByLabelText("Paid from")).toHaveValue("2");
  expect((await offered(screen.getByLabelText("Paid from"))).join()).not.toContain("Old");
  const categories = await offered(screen.getByLabelText("Category"));
  expect(categories).toContain("Food");
  expect(categories).not.toContain("Taxes");
});

test("asks once about an unknown payee and sends the answer", async () => {
  const sent = fakeApi(answers());
  const closed = vi.fn();
  show(<MoneyForm start={{ account_id: "1" }} onClose={closed} />);
  await fill("Ramesh");
  expect(await screen.findByText("Ramesh is new. What was it for?")).toBeInTheDocument();
  expect(screen.queryByText("For Ramesh, next time")).not.toBeInTheDocument();
  await choose(screen.getByLabelText("Category"), "Home");
  expect(screen.getByRole("button", { name: "Always this" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(posted(sent)).toMatchObject({
    kind: "EXPENSE",
    account_id: "1",
    amount: "450",
    payee: "Ramesh",
    category_id: "2",
    remember: "ALWAYS",
  });
});

test("a category offers its subcategories, and a payee can fill in both", async () => {
  const more = [
    { id: "11", key: "FOOD_DELIVERY", parent_id: "1", name: "Food delivery", is_hidden: false },
    { id: "12", key: "EATING_OUT", parent_id: "1", name: "Eating out", is_hidden: false },
    { id: "13", key: "BARS", parent_id: "1", name: "Bars", is_hidden: true },
  ];
  const sent = fakeApi(
    answers({
      "GET /categories": [...CATEGORIES, ...more],
      "GET /categories/suggestion": { category_id: "11", reason: "MERCHANT", options: [] },
    }),
  );
  show(<MoneyForm onClose={vi.fn()} />);
  await fill("Swiggy");
  const category = await screen.findByLabelText("Category");
  await waitFor(() => expect(category).toHaveValue("Food: Food delivery"));
  expect(await offered(category)).toEqual(["No category", "Food", "Food delivery", "Eating out", "Home", "Salary"]);
  await choose(category, "Eating out");
  expect(category).toHaveValue("Food: Eating out");
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await waitFor(() => expect(posted(sent)).toMatchObject({ category_id: "12" }));
});

const CABS = [
  { id: "5", key: "PARTY", parent_id: null, name: "Party", is_hidden: false },
  { id: "6", key: "TRANSPORT", parent_id: null, name: "Transport", is_hidden: false },
  { id: "7", key: "PARTY_CABS", parent_id: "5", name: "Cab", is_hidden: false },
  { id: "8", key: "CABS", parent_id: "6", name: "Cab", is_hidden: false },
];

test("a cab says which one it is, and can be switched to the other", async () => {
  const sent = fakeApi(
    answers({
      "GET /categories": [...CATEGORIES, ...CABS],
      "GET /categories/suggestion": { category_id: "8", reason: "MERCHANT", options: ["8", "7"] },
    }),
  );
  show(<MoneyForm onClose={vi.fn()} />);
  await fill("Uber");
  const choices = within(await screen.findByRole("group", { name: "Which Cab is it?" }));
  expect(choices.getAllByRole("button").map((item) => item.textContent)).toEqual(["Party: Cab", "Transport: Cab"]);
  expect(choices.getByRole("button", { name: "Transport: Cab" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(choices.getByRole("button", { name: "Party: Cab" }));
  expect(choices.getByRole("button", { name: "Party: Cab" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("Category")).toHaveValue("Party: Cab");
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await waitFor(() => expect(posted(sent)).toMatchObject({ category_id: "7", remember: "ONCE" }));
});

test("the note helps to find the category", async () => {
  const sent = fakeApi(answers());
  show(<MoneyForm onClose={vi.fn()} />);
  await fill("Uber");
  await userEvent.type(screen.getByLabelText("Note"), "to the party");
  await waitFor(() => expect(sent.some((item) => /note=to(\+|%20)the(\+|%20)party/.test(item.url))).toBe(true));
});

test("fills in the category of a known payee without asking", async () => {
  const sent = fakeApi(answers({ "GET /categories/suggestion": { category_id: "1", reason: "MERCHANT", options: [] } }));
  show(<MoneyForm onClose={vi.fn()} />);
  await fill("Swiggy");
  await waitFor(() => expect(screen.getByLabelText("Category")).toHaveValue("Food"));
  expect(screen.getByText("From the list of known merchants")).toBeInTheDocument();
  expect(screen.queryByText("For Swiggy, next time")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await waitFor(() => expect(posted(sent)).toMatchObject({ category_id: "1", remember: "ONCE" }));
});

test("another choice for a known payee is for once unless told otherwise", async () => {
  const sent = fakeApi(answers({ "GET /categories/suggestion": { category_id: "1", reason: "MERCHANT", options: [] } }));
  show(<MoneyForm onClose={vi.fn()} />);
  await fill("Swiggy");
  await waitFor(() => expect(screen.getByLabelText("Category")).toHaveValue("Food"));
  await choose(screen.getByLabelText("Category"), "Home");
  expect(screen.getByRole("button", { name: "Just this once" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "Ask each time" }));
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await waitFor(() => expect(posted(sent)).toMatchObject({ category_id: "2", remember: "ASK" }));
});

test("shows a warning about the balance and can still be saved", async () => {
  const text = "ICICI has ₹3,200, and this is ₹4,500.";
  const sent = fakeApi(answers({ "POST /entries/check": [{ kind: "BALANCE", text }] }));
  show(<MoneyForm onClose={vi.fn()} />);
  await fill("Croma", "4500");
  expect(await screen.findByText(text)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await waitFor(() => expect(posted(sent)).toMatchObject({ amount: "4500" }));
});

test("a transfer needs two accounts and has no payee or category", async () => {
  const sent = fakeApi(answers());
  show(<MoneyForm start={{ kind: "TRANSFER", account_id: "1" }} onClose={vi.fn()} />);
  await userEvent.type(await screen.findByLabelText("Amount (₹)"), "1000");
  expect(screen.queryByLabelText("Paid to")).not.toBeInTheDocument();
  await choose(screen.getByLabelText("To"), "ICICI");
  // Choosing the same account on both sides swaps them
  await choose(screen.getByLabelText("From"), "ICICI");
  expect(screen.getByLabelText("To")).toHaveValue("1");
  await userEvent.click(screen.getByRole("button", { name: "Save transfer" }));
  await waitFor(() => expect(posted(sent)).toMatchObject({ kind: "TRANSFER", account_id: "2", to_account_id: "1", payee: null }));
});

test("expenses and income have the same categories, and a choice stays when the type changes", async () => {
  const sent = fakeApi(answers());
  show(<MoneyForm onClose={vi.fn()} />);
  const forExpenses = await offered(await screen.findByLabelText("Category"));
  expect(forExpenses).toEqual(expect.arrayContaining(["Salary", "Food"]));
  await choose(screen.getByLabelText("Category"), "Food");
  await userEvent.click(screen.getByRole("button", { name: "Income" }));
  expect(screen.getByLabelText("Category")).toHaveValue("Food");
  expect((await offered(screen.getByLabelText("Category"))).sort()).toEqual(forExpenses.sort());
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "120");
  await userEvent.click(screen.getByRole("button", { name: "Save income" }));
  await waitFor(() => expect(posted(sent)).toMatchObject({ kind: "INCOME", category_id: "1" }));
});

test("the button counts down after a transaction, and when the server says it is too soon", async () => {
  const refusal = () =>
    new Response(JSON.stringify({ detail: "Ready in 3 seconds." }), { status: 429, headers: { "Retry-After": "3" } });
  const sent = fakeApi(answers({ "POST /entries": refusal }));
  show(<MoneyForm onClose={vi.fn()} />);
  await fill("Zepto");
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  const save = screen.getByRole("button", { name: "Save expense" });
  await waitFor(() => expect(save).toHaveAccessibleDescription("Ready in 3 seconds"));
  act(() => saveTurn.used());
  await waitFor(() => expect(save).toHaveAccessibleDescription("Ready in 5 seconds"));
  const tries = sent.length;
  await userEvent.click(save);
  expect(sent).toHaveLength(tries);
  act(() => saveTurn.reset());
  await waitFor(() => expect(save).not.toHaveAttribute("aria-disabled"));
});

test("an old transaction keeps its category and can be saved without waiting", async () => {
  const existing = {
    id: "7",
    kind: "EXPENSE" as const,
    account_id: "3",
    account_name: "Old",
    to_account_id: null,
    to_account_name: null,
    entry_date: "2024-01-01",
    entry_time: null,
    amount: "50.00",
    payee: "Swiggy",
    category_id: "2",
    category_name: "Home",
    subcategory_name: null,
    category_options: [],
    note: null,
    source: "VOICE" as const,
  };
  saveTurn.used();
  const sent = fakeApi(
    answers({ "PUT /entries/7": { id: "7" }, "GET /categories/suggestion": { category_id: "1", reason: "MERCHANT", options: [] } }),
  );
  show(<MoneyForm existing={existing} onClose={vi.fn()} />);
  await waitFor(() => expect(screen.getByLabelText("Category")).toHaveValue("Home"));
  expect(screen.getByLabelText("Paid from")).toHaveValue("3");
  fireEvent.change(screen.getByLabelText("Amount (₹)"), { target: { value: "60" } });
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /entries/7")?.body).toMatchObject({ amount: "60", category_id: "2" }),
  );
});

test("the type is chosen in the form, and the button for saving follows it", async () => {
  fakeApi(answers());
  show(<MoneyForm onClose={vi.fn()} />);
  const type = within(await screen.findByRole("group", { name: "Type" }));
  expect(type.getAllByRole("button").map((item) => item.textContent)).toEqual(["Expense", "Income", "Transfer"]);
  await userEvent.click(type.getByRole("button", { name: "Income" }));
  expect(screen.getByLabelText("Into")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save income" })).toBeInTheDocument();
});

test("the time is filled in with now, can be changed, and can't be later today", async () => {
  const sent = fakeApi(answers());
  show(<MoneyForm onClose={vi.fn()} />);
  await fill("Zepto");
  const time = screen.getByLabelText("Time");
  expect(time).toHaveValue(timeNow());
  expect(time).toHaveAttribute("max", timeNow());
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2024-01-01" } });
  expect(time).not.toHaveAttribute("max");
  fireEvent.change(time, { target: { value: "23:15" } });
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await waitFor(() => expect(posted(sent)).toMatchObject({ entry_date: "2024-01-01", entry_time: "23:15" }));
});

test("a card says what is owed on it and what is left", async () => {
  const card = account("4", "Amex", { type: "CREDIT_CARD", balance: "-8000", credit_limit: "150000", last_used: true });
  fakeApi(answers({ "GET /accounts": [account("1", "HDFC"), card] }));
  show(<MoneyForm onClose={vi.fn()} />);
  expect(await screen.findByLabelText("Paid from")).toHaveAccessibleDescription("You owe ₹8,000 and have ₹1,42,000 left");
});
