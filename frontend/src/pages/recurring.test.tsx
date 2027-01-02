import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Recurring, RecurringLink } from "../api/recurring";
import { today } from "../lib/format";
import { ACCOUNT } from "../test/accounts";
import { choose, offered } from "../test/choose";
import { fakeApi, show } from "../test/render";
import { RecurringForm } from "../components/RecurringForm";
import { RecurringPage } from "./RecurringPage";

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

const RENT: Recurring = {
  kind: "PAYMENT",
  ref: "rent",
  name: "Rent",
  into: null,
  amount: "18000.00",
  is_estimate: false,
  is_deducted: true,
  frequency: "Every month",
  next_date: "2099-01-31",
  status: "ACTIVE",
  account_id: "1",
  account_name: "HDFC",
  issuer: null,
  isin: null,
  plan: {
    id: "rent",
    category_id: null,
    note: null,
    investment_id: null,
    loan_id: null,
    interval_count: 1,
    interval_unit: "MONTH",
    repeat_on: "SAME_DAY",
    end_date: null,
    paid_count: 3,
  },
};
const SIP: Recurring = {
  ...RENT,
  kind: "SIP",
  ref: "sip",
  name: "Alpha Fund",
  plan: null,
  account_id: null,
  account_name: null,
  is_deducted: false,
};
const LINK: RecurringLink = {
  kind: "SIP",
  ref: "sip",
  name: "Alpha Fund",
  detail: "SIP",
  amount: "5000.00",
  frequency: "Every month",
  next_date: "2099-01-05",
  account_id: null,
};
const PPF: RecurringLink = {
  ...LINK,
  kind: "INVESTMENT",
  ref: "ppf",
  name: "My PPF",
  detail: "PPF",
  amount: null,
  frequency: null,
  next_date: null,
};
const LOAN: RecurringLink = {
  ...LINK,
  kind: "LOAN",
  ref: "loan",
  name: "Home loan",
  detail: "Loan EMI",
  amount: "21000.00",
  frequency: null,
};

const answers = (more = {}) => ({
  "GET /recurring": { total: 2, month: "23000.00", items: [RENT, SIP] },
  "GET /recurring/links": [LINK, PPF, LOAN],
  "GET /accounts": [ACCOUNT, { ...ACCOUNT, id: "2", name: "SBI", last_used: false }],
  "GET /categories": [{ id: "9", key: "HOME", parent_id: null, name: "Housing", is_hidden: false }],
  "GET /categories/suggestion": { category_id: "9", reason: "WORDS", options: [] },
  "POST /recurring": null,
  "POST /recurring/preview": { frequency: "Every month", past_count: 4, past_amount: "2000.00", next_date: "2099-01-01" },
  ...more,
});

const openForm = async () => {
  await userEvent.click(await screen.findByRole("button", { name: "Add recurring payment" }));
  const dialog = await screen.findByRole("dialog");
  await within(dialog).findByLabelText("Goes into");
  return dialog;
};
const next = () => userEvent.click(screen.getByRole("button", { name: "Continue" }));

test("everything that repeats is listed with what it takes and from where", async () => {
  fakeApi(answers());
  show(<RecurringPage />);
  const rows = (await screen.findAllByRole("row")).slice(1);
  expect(screen.getByText("₹23,000 in the next 30 days")).toBeInTheDocument();
  expect(within(rows[0]).getByText("Paid 3 times")).toBeInTheDocument();
  expect(within(rows[0]).getByText("HDFC")).toBeInTheDocument();
  expect(within(rows[1]).getByRole("link", { name: "Alpha Fund" })).toHaveAttribute("href", "/sips/sip");
  expect(within(rows[1]).getByText("No account chosen")).toBeInTheDocument();
  expect(within(rows[1]).getByText("Not taken out by itself")).toBeInTheDocument();
});

test("an expense that goes into nothing", async () => {
  const sent = fakeApi(answers());
  show(<RecurringPage />);
  await openForm();
  await userEvent.type(screen.getByLabelText("Name"), "Rent");
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "18000");
  await waitFor(() => expect(screen.getByLabelText("Category")).toHaveValue("Housing"));
  await next();
  await choose(screen.getByLabelText("Paid from"), "SBI");
  await userEvent.click(screen.getByRole("button", { name: "Save payment" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /recurring")).toBeDefined());
  expect(sent.find((item) => item.call === "POST /recurring")!.body).toEqual({
    name: "Rent",
    amount: "18000",
    account_id: "2",
    note: null,
    investment_id: null,
    loan_id: null,
    interval_count: 1,
    interval_unit: "MONTH",
    repeat_on: "SAME_DAY",
    start_date: today(),
    end_date: null,
    installment_count: null,
    add_past: true,
  });
});

test("choosing a SIP only sets its account, so nothing is taken twice", async () => {
  const sent = fakeApi(answers({ "PATCH /sips/sip": {} }));
  show(<RecurringPage />);
  await openForm();
  await choose(screen.getByLabelText("Goes into"), "Alpha Fund");
  expect(screen.queryByLabelText("Amount (₹)")).not.toBeInTheDocument();
  expect(screen.getByText(/already has its own amount and dates, next on 5 Jan 2099/)).toBeInTheDocument();
  await next();
  await userEvent.click(screen.getByRole("button", { name: "Save account" }));
  expect(screen.getByText("From no account")).toBeInTheDocument();
  expect(screen.getByText("From HDFC")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(sent.find((item) => item.call === "PATCH /sips/sip")?.body).toEqual({ account_id: "1" }));
  expect(sent.some((item) => item.call === "POST /recurring")).toBe(false);
});

test("a loan fills in its EMI, and an investment is no spending", async () => {
  const sent = fakeApi(answers());
  show(<RecurringPage />);
  await openForm();
  expect((await offered(screen.getByLabelText("Goes into")))[0]).toMatch(/^Nothing/);
  await choose(screen.getByLabelText("Goes into"), "Home loan");
  expect(screen.getByLabelText("Amount (₹)")).toHaveValue("21,000");
  await choose(screen.getByLabelText("Goes into"), "My PPF");
  expect(screen.getByLabelText("Name")).toHaveValue("My PPF");
  expect(screen.queryByLabelText("Category")).not.toBeInTheDocument();
  await next();
  await userEvent.click(screen.getByRole("button", { name: "Save payment" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /recurring")?.body).toMatchObject({ investment_id: "ppf", loan_id: null }),
  );
});

test("past payments are only added when they are wanted", async () => {
  const sent = fakeApi(answers());
  show(<RecurringPage />);
  await openForm();
  await userEvent.type(screen.getByLabelText("Name"), "Gym");
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "500");
  await next();
  const first = screen.getByLabelText("First payment");
  await userEvent.clear(first);
  await userEvent.type(first, "2024-01-05");
  await userEvent.click(await screen.findByRole("checkbox", { name: "Also add the 4 past payments, ₹2,000 in all" }));
  await userEvent.click(screen.getByRole("button", { name: "Save payment" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /recurring")?.body).toMatchObject({ start_date: "2024-01-05", add_past: false }),
  );
});

test("a payment can be paused, skipped and changed", async () => {
  const sent = fakeApi(answers({ "PUT /recurring/rent": null, "PUT /recurring/rent/paused": null, "POST /recurring/rent/skip": null }));
  show(<RecurringPage />);
  const pick = async (item: string) => {
    const button = await screen.findByRole("button", { name: "Actions for Rent" });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    await userEvent.click(screen.getByRole("menuitem", { name: item }));
  };
  const confirm = () => userEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await pick("Pause");
  expect(within(screen.getByRole("dialog", { name: "Is this right?" })).getByText("Paused")).toBeInTheDocument();
  expect(sent.some((item) => item.call === "PUT /recurring/rent/paused")).toBe(false);
  await confirm();
  await waitFor(() => expect(sent.find((item) => item.call === "PUT /recurring/rent/paused")?.body).toEqual({ paused: true }));
  await pick("Skip the next one");
  expect(screen.getByText("Next on 31 Jan 2099")).toBeInTheDocument();
  await confirm();
  await waitFor(() => expect(sent.some((item) => item.call === "POST /recurring/rent/skip")).toBe(true));
  await pick("Edit");
  const amount = await screen.findByLabelText("Amount (₹)");
  await userEvent.clear(amount);
  await userEvent.type(amount, "19000");
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  const card = screen.getByRole("dialog", { name: "Is this right?" });
  expect(card).toHaveTextContent(/Until now₹18,000every month.*From now on₹19,000every month/);
  await userEvent.click(within(card).getByRole("button", { name: "Back" }));
  expect(amount).toHaveValue("19,000");
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await confirm();
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /recurring/rent")?.body).toMatchObject({
      amount: "19000",
      start_date: "2099-01-31",
      interval_unit: "MONTH",
      end_date: null,
    }),
  );
});

test("an empty page says how to begin", async () => {
  fakeApi(answers({ "GET /recurring": { total: 0, month: "0", items: [] } }));
  show(<RecurringPage />);
  expect(await screen.findByText(/taken from your account on its day/)).toBeInTheDocument();
});

test("a payment can end in the past, and what it paid since then goes", async () => {
  const sent = fakeApi(answers({ "GET /recurring/rent/after": { count: 1, amount: "18000.00" }, "PUT /recurring/rent": null }));
  show(<RecurringPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Actions for Rent" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
  await screen.findByLabelText("Goes into");
  await userEvent.click(screen.getByRole("button", { name: "When and from where" }));
  await userEvent.click(screen.getByLabelText("Recurrence"));
  await choose(screen.getByLabelText("Ends"), "On a date");
  fireEvent.change(screen.getByLabelText("End date"), { target: { value: "2024-02-10" } });
  await userEvent.click(screen.getByRole("button", { name: "Set recurrence" }));
  expect(await screen.findByRole("checkbox", { name: /Also delete the payment after 10 Feb 2024, ₹18,000/ })).toBeChecked();
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  expect(screen.getByText("Nothing left to pay")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /recurring/rent")?.body).toMatchObject({
      start_date: "2099-01-31",
      end_date: "2024-02-10",
      remove_later: true,
    }),
  );
});

test("a new payment sends its end, and says when it is already over", async () => {
  const over = { frequency: "Every month", past_count: 2, past_amount: "36000.00", next_date: null };
  const sent = fakeApi(answers({ "POST /recurring/preview": over }));
  show(<RecurringPage />);
  await openForm();
  await userEvent.type(screen.getByLabelText("Name"), "Rent");
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "18000");
  await next();
  fireEvent.change(screen.getByLabelText("First payment"), { target: { value: "2024-01-05" } });
  await userEvent.click(screen.getByLabelText("Recurrence"));
  await choose(screen.getByLabelText("Ends"), "On a date");
  fireEvent.change(screen.getByLabelText("End date"), { target: { value: "2024-02-10" } });
  await userEvent.click(screen.getByRole("button", { name: "Set recurrence" }));
  expect(await screen.findByText("It has already ended, so nothing is paid from today on.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save payment" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /recurring")?.body).toMatchObject({ start_date: "2024-01-05", end_date: "2024-02-10" }),
  );
});

test("every recurring payment has a logo, or a picture of what it is for", async () => {
  const item = (kind: Recurring["kind"], name: string, more = {}): Recurring => ({ ...SIP, kind, ref: name, name, ...more });
  const items = [
    item("SIP", "Nippon India Small Cap Fund - Direct Plan"),
    item("SIP", "ITC Limited", { isin: "INE154A01025" }),
    item("INSTALMENT", "Holiday money", { issuer: "State Bank of India" }),
    item("PAYMENT", "Netflix", { plan: RENT.plan }),
    { ...RENT, plan: { ...RENT.plan!, category_id: "9" } },
  ];
  fakeApi({
    "GET /recurring": { total: items.length, items, month: "0" },
    "GET /accounts": [ACCOUNT],
    "GET /categories": [{ id: "9", parent_id: null, key: "RENT", name: "Rent", is_hidden: false }],
    "GET /logos/source": { client_id: "id" },
  });
  show(<RecurringPage />);
  const logo = async (name: string | RegExp) => (await screen.findByText(name)).closest("td, li")!.querySelector(".logo")!;
  const picture = async (name: string | RegExp) => (await logo(name)).querySelector("img")?.getAttribute("src");
  await waitFor(async () => expect(await picture(/^Nippon India/)).toContain("https://mf.nipponindiaim.com/"));
  // Where the first place has none, the next one is asked
  (await logo(/^Nippon India/)).querySelector("img")!.dispatchEvent(new Event("error"));
  await waitFor(async () => expect(await picture(/^Nippon India/)).toContain("/domain/nipponindiaim.com/"));
  expect(await picture("ITC Limited")).toContain("/isin/INE154A01025/");
  expect(await picture("Holiday money")).toContain("/sbin/symbol.svg");
  expect(await picture("Netflix")).toContain("/netflix/default.svg");
  await waitFor(async () => expect((await logo("Rent")).querySelector(".lucide-key-round")).toBeInTheDocument());
});

test("only the amount is sent as new when only that was typed or said", async () => {
  const plan = { ...RENT.plan!, category_id: "4", note: "Flat 12", interval_count: 2, repeat_on: "SAME_WEEKDAY" as const, end_date: "2099-12-31" };
  const rent = { ...RENT, next_date: "2099-01-12", frequency: "Every 2 months on the second Monday", plan };
  const sent = fakeApi(answers({ "PUT /recurring/rent": null }));
  show(<RecurringForm existing={rent} start={{ amount: "19000.00", date: null, repeat_on: null }} onClose={() => {}} />);
  await userEvent.click(await screen.findByRole("button", { name: "Save changes" }));
  const card = screen.getByRole("dialog", { name: "Is this right?" });
  expect(card).toHaveTextContent(/₹18,000every 2 months on the second Monday.*₹19,000every 2 months on the second Monday/);
  await userEvent.click(within(card).getByRole("button", { name: "Confirm" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /recurring/rent")?.body).toMatchObject({
      name: "Rent",
      amount: "19000",
      account_id: "1",
      category_id: "4",
      note: "Flat 12",
      interval_count: 2,
      interval_unit: "MONTH",
      repeat_on: "SAME_WEEKDAY",
      start_date: "2099-01-12",
      end_date: "2099-12-31",
    }),
  );
});
