import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import { AccountForm } from "../components/AccountForm";
import { periodDates } from "../components/PeriodPicker";
import { ACCOUNT } from "../test/accounts";
import { fakeApi, show } from "../test/render";
import { AccountsPage } from "./AccountsPage";
import { MoneyAccountPage } from "./MoneyAccountPage";
import { RulesPage } from "./RulesPage";
import { SpendingPage } from "./SpendingPage";
import { choose } from "../test/choose";

afterEach(() => vi.unstubAllGlobals());

const CARD = {
  ...ACCOUNT,
  id: "2",
  type: "CREDIT_CARD",
  name: "Regalia",
  balance: "-2500.00",
  available: "47500.00",
  credit_limit: "50000",
};

test("accounts show what is there and what is owed separately", async () => {
  fakeApi({ "GET /accounts": [ACCOUNT, CARD, { ...ACCOUNT, id: "3", name: "Old", balance: "0", closed_on: "2024-01-01" }] });
  show(<AccountsPage />);
  expect(await screen.findByText("In your accounts")).toBeInTheDocument();
  expect(screen.getAllByText("₹1,25,000")).toHaveLength(2);
  expect(screen.getAllByText("−₹2,500")).toHaveLength(2);
  expect(screen.getByText("₹1,22,500")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View spending from HDFC" })).toHaveAttribute("href", "/spending?account=1");
  expect(screen.getAllByRole("heading", { level: 2 }).map((item) => item.textContent)).toEqual(["Bank accounts", "Credit cards"]);
  expect(screen.getByRole("link", { name: "HDFC" }).closest("details")).toBeNull();
  expect(screen.getByText("Closed accounts").closest("details")).not.toHaveAttribute("open");
});

test("a new user is asked to add an account first", async () => {
  fakeApi({ "GET /accounts": [] });
  show(<AccountsPage />);
  expect(await screen.findByText("Start with the account you use most")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add transaction" })).not.toBeInTheDocument();
});

test("a credit card is added with what is owed and its own questions", async () => {
  const sent = fakeApi({ "POST /accounts": CARD });
  show(<AccountForm onClose={vi.fn()} />);
  await choose(screen.getByLabelText("Type"), "Credit card");
  await userEvent.type(screen.getByLabelText("Name"), "Regalia");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByText("Step 2 of 4")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Amount owed (₹)"), "2500");
  expect(screen.queryByLabelText(/Warn below/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await userEvent.type(screen.getByLabelText("Due day, optional"), "25");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await userEvent.click(screen.getByRole("button", { name: "Yellow" }));
  await userEvent.click(screen.getByRole("button", { name: "Save account" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /accounts")?.body).toMatchObject({
      type: "CREDIT_CARD",
      color: "#F5D90A",
      opening_balance: "2500",
      due_day: 25,
      statement_day: null,
    }),
  );
});

test("a wrong UPI ID or ending is explained when the box is left", async () => {
  fakeApi({});
  show(<AccountForm onClose={vi.fn()} />);
  const upi = screen.getByLabelText("UPI IDs, optional");
  await userEvent.type(upi, "demo");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await userEvent.tab();
  expect(await screen.findByRole("alert")).toHaveTextContent("Invalid UPI ID. Write it like name@okhdfcbank.");
  await userEvent.type(upi, "@okhdfcbank, me@ybl");
  await userEvent.type(screen.getByLabelText("Last 4 digits, optional"), "12");
  await userEvent.tab();
  expect(await screen.findByRole("alert")).toHaveTextContent("Invalid number. Enter exactly 4 digits.");
  await userEvent.type(screen.getByLabelText("Name"), "HDFC");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByText("Step 1 of 3")).toBeInTheDocument();
});

test("cash is asked about in one step, and the colour in the next", async () => {
  fakeApi({});
  show(<AccountForm onClose={vi.fn()} />);
  await choose(screen.getByLabelText("Type"), "Cash");
  expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Continue" })).toHaveAccessibleDescription("Fill in to continue: Name Balance");
});

test("closing and deleting an account are folded away, below its statement", async () => {
  const sent = fakeApi({
    "GET /accounts/1": ACCOUNT,
    "GET /accounts/1/history": [],
    "GET /accounts/1/statement": { total: 0, items: [] },
    "PUT /accounts/1/closing": null,
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/accounts/1"]}>
        <Routes>
          <Route path="/accounts/:id" element={<MoneyAccountPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Its statement starts with the first transaction")).toBeInTheDocument();
  const edit = screen.getByRole("button", { name: "Edit details" });
  const fold = screen.getByText("Close or delete").closest("details")!;
  expect(fold).not.toHaveAttribute("open");
  expect(fold).not.toContainElement(edit);
  expect(within(fold).getByText("Hold to delete")).toBeInTheDocument();
  await userEvent.click(within(fold).getByText("Close account"));
  await waitFor(() => expect(sent.some((item) => item.call === "PUT /accounts/1/closing")).toBe(true));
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
    { ref: "1", name: "Food", amount: "600.00", share: 0.6, previous: "1500.00" },
    { ref: null, name: "Without a category", amount: "400.00", share: 0.4, previous: "0.00" },
  ],
  by_payee: [{ ref: null, name: "Swiggy", amount: "1000.00", share: 1, previous: "0.00" }],
  by_account: [{ ref: "1", name: "HDFC", amount: "1000.00", share: 1, previous: "0.00" }],
};

test("spending is compared with the period before, and a part opens its transactions", async () => {
  const sent = fakeApi({ "GET /entries/spending": SPENDING, "GET /entries": { total: 0, items: [] } });
  show(<SpendingPage />);
  expect(await screen.findByText("₹500 less than before")).toBeInTheDocument();
  const food = screen.getByRole("button", { name: "Food" });
  await userEvent.click(food);
  expect(await screen.findByRole("heading", { name: "Food" })).toBeInTheDocument();
  expect(sent.at(-1)?.url).toContain("category_id=1");
  await userEvent.click(screen.getByRole("button", { name: "Show all transactions" }));
  expect(screen.getByRole("heading", { name: "Transactions" })).toBeInTheDocument();
});

test("a category inside an account opens only its transactions from there", async () => {
  const [food] = SPENDING.by_category;
  const hdfc = { ...SPENDING.by_account[0], parts: [{ ...food, parts: [] }] };
  const sent = fakeApi({ "GET /entries/spending": { ...SPENDING, by_account: [hdfc] }, "GET /entries": { total: 0, items: [] } });
  show(<SpendingPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Show details of HDFC" }));
  await userEvent.click(screen.getAllByRole("button", { name: "Food" }).at(-1)!);
  expect(await screen.findByRole("heading", { name: "Food, HDFC" })).toBeInTheDocument();
  expect(sent.at(-1)?.url).toMatch(/category_id=1/);
  expect(sent.at(-1)?.url).toMatch(/account_id=1/);
});

test("subcategories are listed in their category, and can be added there", async () => {
  const home = { id: "1", key: "HOME", parent_id: null, name: "Home", is_hidden: false };
  const sent = fakeApi({
    "GET /categories": [home, { ...home, id: "2", key: "RENT", parent_id: "1", name: "Rent" }],
    "GET /rules": { total: 0, items: [] },
    "POST /categories": { ...home, id: "3", key: null, parent_id: "1", name: "Plants" },
  });
  show(<RulesPage />);
  const fold = (await screen.findByText("Home")).closest("details")!;
  expect(fold.querySelector("summary")).toHaveTextContent("Rent");
  await userEvent.click(within(fold).getByText("Add subcategory"));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("Goes in Home")).toBeInTheDocument();
  await userEvent.type(dialog.getByLabelText("Name"), "Plants");
  await userEvent.click(dialog.getByRole("button", { name: "Save subcategory" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /categories")?.body).toEqual({
      name: "Plants",
      parent_id: "1",
    }),
  );
});

test("categories come first, the same ones for expenses and income, and rules have their own tab", async () => {
  const food = { id: "1", key: "FOOD", parent_id: null, name: "Food", is_hidden: false };
  const sent = fakeApi({
    "GET /categories": [food, { ...food, id: "2", key: "OTHER_INCOME", name: "Income" }],
    "GET /rules": { total: 0, items: [] },
    "POST /categories": { ...food, id: "3", key: null, name: "Parties" },
  });
  show(<RulesPage />);
  expect(await screen.findByText("Food")).toBeInTheDocument();
  expect(screen.getByText("Income")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Your rules" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add category" }));
  await userEvent.type(screen.getByLabelText("Name"), "Parties");
  await userEvent.click(screen.getByRole("button", { name: "Save category" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /categories")?.body).toEqual({ name: "Parties", parent_id: null }),
  );
  await userEvent.click(screen.getByRole("tab", { name: "Rules" }));
  expect(await screen.findByRole("heading", { name: "Your rules" })).toBeInTheDocument();
  expect(screen.queryByText("Food")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add rule" })).toBeInTheDocument();
});

test("the same subcategory in two categories is pointed out", async () => {
  const party = { id: "1", key: "PARTY", parent_id: null, name: "Party", is_hidden: false };
  const transport = { ...party, id: "2", key: "TRANSPORT", name: "Transport" };
  fakeApi({
    "GET /categories": [
      party,
      transport,
      { ...party, id: "3", key: "PARTY_CABS", parent_id: "1", name: "Cabs" },
      { ...party, id: "4", key: "CABS", parent_id: "2", name: "Cabs" },
      { ...party, id: "5", key: "PARKING", parent_id: "2", name: "Parking" },
    ],
    "GET /rules": { total: 0, items: [] },
  });
  show(<RulesPage />);
  expect(await screen.findByText("Also in Party")).toBeInTheDocument();
  expect(screen.getByText("Also in Transport")).toBeInTheDocument();
  await userEvent.click(within(screen.getByText("Party").closest("details")!).getByText("Add subcategory"));
  await userEvent.type(screen.getByLabelText("Name"), "parking");
  expect(screen.getByText(/^parking is also in Transport/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save subcategory" })).toBeEnabled();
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
    "GET /categories": [{ id: "1", key: "HOME", parent_id: null, name: "Home", is_hidden: false }],
    "GET /rules": {
      total: 1,
      items: [{ id: "5", kind: "EXPENSE", match: "PAYEE", text: "Ramesh", category_id: null, category_name: null, used: 3 }],
    },
    "POST /rules": { id: "6", changed: 2 },
  });
  show(<RulesPage />);
  await userEvent.click(screen.getByRole("tab", { name: "Rules" }));
  const row = (await screen.findByText("Ramesh")).closest("tr")!;
  expect(within(row).getByText("Ask each time")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add rule" }));
  const dialog = within(screen.getByRole("dialog"));
  await userEvent.type(dialog.getByLabelText("Word"), "maid");
  await choose(dialog.getByLabelText("Category"), "Home");
  await userEvent.click(dialog.getByRole("button", { name: "All of them" }));
  await userEvent.click(dialog.getByRole("button", { name: "Save rule" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /rules")?.body).toEqual({
      kind: "EXPENSE",
      match: "KEYWORD",
      text: "maid",
      category_id: "1",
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
