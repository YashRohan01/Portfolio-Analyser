import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { AccountForm } from "../components/AccountForm";
import { periodDates } from "../components/PeriodPicker";
import { fakeApi, show } from "../test/render";
import { AccountsPage } from "./AccountsPage";
import { RulesPage } from "./RulesPage";
import { SpendingPage } from "./SpendingPage";

afterEach(() => vi.unstubAllGlobals());

const ACCOUNT = {
  id: 1,
  type: "SAVINGS",
  name: "HDFC",
  bank: "HDFC Bank",
  last4: "4821",
  upi_ids: [],
  opening_balance: "0",
  opened_on: "2024-01-01",
  low_balance: null,
  credit_limit: null,
  statement_day: null,
  due_day: null,
  closed_on: null,
  balance: "125000.00",
  available: "125000.00",
  next_due: null,
  is_low: false,
  last_used: true,
};
const CARD = { ...ACCOUNT, id: 2, type: "CREDIT_CARD", name: "Regalia", balance: "-2500.00", available: "47500.00", credit_limit: "50000" };

test("accounts show what is there and what is owed separately", async () => {
  fakeApi({ "GET /accounts": [ACCOUNT, CARD, { ...ACCOUNT, id: 3, name: "Old", balance: "0", closed_on: "2024-01-01" }] });
  show(<AccountsPage />);
  expect(await screen.findByText("In your accounts")).toBeInTheDocument();
  expect(screen.getAllByText("₹1,25,000")).toHaveLength(2);
  expect(screen.getByText("₹2,500 owed")).toBeInTheDocument();
  expect(screen.getByText("Savings account, HDFC Bank, ending 4821", { selector: "section:nth-of-type(1) *" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Closed accounts" })).toBeInTheDocument();
});

test("a new user is asked to add an account first", async () => {
  fakeApi({ "GET /accounts": [] });
  show(<AccountsPage />);
  expect(await screen.findByText("No accounts yet")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add expense" })).not.toBeInTheDocument();
});

test("a credit card is added with what is owed and its own questions", async () => {
  const sent = fakeApi({ "POST /accounts": CARD });
  show(<AccountForm onClose={vi.fn()} />);
  await userEvent.selectOptions(screen.getByLabelText("Type"), "Credit card");
  await userEvent.type(screen.getByLabelText("Name"), "Regalia");
  await userEvent.type(screen.getByLabelText("Amount owed (₹)"), "2500");
  await userEvent.type(screen.getByLabelText("Due day (optional)"), "25");
  expect(screen.queryByLabelText(/Warn below/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save account" }));
  await waitFor(() =>
    expect(sent.at(0)?.body).toMatchObject({ type: "CREDIT_CARD", opening_balance: "2500", due_day: 25, statement_day: null }),
  );
});

const SPENDING = {
  since: "2024-01-01",
  until: "2024-01-31",
  previous_since: "2023-12-01",
  previous_until: "2023-12-31",
  total: "1000.00",
  previous: "1500.00",
  count: 2,
  step: "DAY",
  points: [{ date: "2024-01-01", amount: 1000 }],
  by_category: [
    { ref: 1, name: "Food", amount: "600.00", share: 0.6, previous: "1500.00" },
    { ref: null, name: "Without a category", amount: "400.00", share: 0.4, previous: "0.00" },
  ],
  by_payee: [{ ref: null, name: "Swiggy", amount: "1000.00", share: 1, previous: "0.00" }],
  by_account: [{ ref: 1, name: "HDFC", amount: "1000.00", share: 1, previous: "0.00" }],
};

test("spending is compared with the period before, and a part opens its transactions", async () => {
  const sent = fakeApi({ "GET /entries/spending": SPENDING, "GET /entries": { total: 0, items: [] } });
  show(<SpendingPage />);
  expect(await screen.findByText("₹500 less now")).toBeInTheDocument();
  const food = screen.getByRole("button", { name: "Food" });
  await userEvent.click(food);
  expect(await screen.findByRole("heading", { name: "Food" })).toBeInTheDocument();
  expect(sent.at(-1)?.url).toContain("category_id=1");
  await userEvent.click(screen.getByRole("button", { name: "Show all transactions" }));
  expect(screen.getByRole("heading", { name: "Transactions" })).toBeInTheDocument();
});

test("transactions without a category can be sorted from the notice, whatever their date", async () => {
  const sent = fakeApi({ "GET /entries/spending": SPENDING, "GET /entries": { total: 2, items: [] } });
  show(<SpendingPage />);
  expect(await screen.findByText(/2 transactions have no category/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Sort them" }));
  expect(await screen.findByRole("heading", { name: "Without a category" })).toBeInTheDocument();
  expect(sent.at(-1)?.url).toContain("uncategorised=true");
  expect(sent.at(-1)?.url).not.toContain("since");
});

test("rules are listed with their category, and a new one can change past transactions", async () => {
  const sent = fakeApi({
    "GET /categories": [{ id: 1, key: "HOME", kind: "EXPENSE", name: "Home", is_hidden: false }],
    "GET /rules": {
      total: 1,
      items: [{ id: 5, kind: "EXPENSE", match: "PAYEE", text: "Ramesh", category_id: null, category_name: null, used: 3 }],
    },
    "POST /rules": { id: 6, changed: 2 },
  });
  show(<RulesPage />);
  const row = (await screen.findByText("Ramesh")).closest("tr")!;
  expect(within(row).getByText("Ask each time")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add rule" }));
  const dialog = within(screen.getByRole("dialog"));
  await userEvent.type(dialog.getByLabelText("Word"), "maid");
  await userEvent.selectOptions(dialog.getByLabelText("Category"), "Home");
  await userEvent.click(dialog.getByRole("button", { name: "All of them" }));
  await userEvent.click(dialog.getByRole("button", { name: "Save rule" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /rules")?.body).toEqual({
      kind: "EXPENSE",
      match: "KEYWORD",
      text: "maid",
      category_id: 1,
      apply_to: "ALL",
    }),
  );
});

test("periods are whole months", () => {
  expect(periodDates("THIS", "2024-03-31")).toEqual({ since: "2024-03-01", until: "2024-03-31" });
  expect(periodDates("LAST", "2024-03-31")).toEqual({ since: "2024-02-01", until: "2024-02-29" });
  expect(periodDates("LAST", "2024-01-05")).toEqual({ since: "2023-12-01", until: "2023-12-31" });
  expect(periodDates("3M", "2024-01-05")).toEqual({ since: "2023-11-01", until: "2024-01-05" });
  expect(periodDates("YEAR", "2024-03-31")).toEqual({ since: "2024-01-01", until: "2024-03-31" });
});
