import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import { HOLD_TIME } from "../components/HoldButton";
import { ACCOUNT } from "../test/accounts";
import { choose } from "../test/choose";
import { fakeApi, show } from "../test/render";
import { TransactionsPage } from "./TransactionsPage";

afterEach(() => vi.unstubAllGlobals());

const ENTRY = {
  id: "e1",
  kind: "EXPENSE",
  account_id: "1",
  account_name: "HDFC",
  to_account_id: null,
  to_account_name: null,
  entry_date: "2024-01-05",
  entry_time: null,
  amount: "450.00",
  payee: "Swiggy",
  category_id: "c1",
  category_name: "Food",
  subcategory_name: null,
  category_options: [],
  note: null,
  source: "TYPED",
};
const DEPOSIT = {
  investment_id: "i1",
  name: "Holiday money",
  type_name: "Fixed deposit (FD)",
  what: "OPENING",
  label: null,
  on: "2024-01-10",
  amount: "50000.00",
  direction: "IN",
  account_id: "1",
  account_name: "HDFC",
  entry_id: null,
  monthly: false,
  removes: "INVESTMENT",
};
const list = (...items: unknown[]) => ({ total: items.length, items });
const API = {
  "GET /accounts": [ACCOUNT, { ...ACCOUNT, id: "2", name: "ICICI" }, { ...ACCOUNT, id: "3", name: "Cash" }],
  "GET /categories": [
    { id: "c1", parent_id: null, key: "FOOD", name: "Food", is_hidden: false },
    { id: "c2", parent_id: "c1", key: null, name: "Groceries", is_hidden: false },
    { id: "c3", parent_id: null, key: null, name: "Salary", is_hidden: false },
  ],
  "GET /entries": list(ENTRY),
  "GET /transactions": list(),
  "GET /stocks/transactions": list(),
  "GET /investments/transactions": list(DEPOSIT),
  "GET /transactions/counts": { bank: 1, funds: 3, stocks: 0, etfs: 0, fixed_deposits: 2, other_assets: 0 },
};
type Sent = ReturnType<typeof fakeApi>;
const asked = (sent: Sent, call: string) => new URL(sent.filter((item) => item.call === call).at(-1)!.url, "http://test").searchParams;

async function hold(row: string, label: string) {
  await userEvent.click(await screen.findByRole("button", { name: row }));
  const button = screen.getByRole("menuitem", { name: label });
  fireEvent.pointerDown(button, { button: 0 });
  await new Promise((done) => setTimeout(done, HOLD_TIME + 50));
}

test("filters are combined, stay for every tab, and are cleared together", async () => {
  const sent = fakeApi(API);
  show(<TransactionsPage />);
  await screen.findByText("Swiggy");
  expect(screen.getByText("1 in total")).toBeInTheDocument();
  expect(sent.some((item) => item.call === "GET /transactions/counts")).toBe(false);

  const accounts = screen.getByRole("combobox", { name: "Accounts" });
  await choose(accounts, "HDFC");
  await userEvent.click(screen.getByRole("option", { name: /ICICI/ }));
  await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "food 450");
  await userEvent.type(screen.getByLabelText("Amount from (₹)"), "100");
  await choose(screen.getByRole("combobox", { name: "Type" }), "Expenses");
  await choose(screen.getByRole("combobox", { name: "Categories" }), "Food");
  await waitFor(() => {
    const query = asked(sent, "GET /entries");
    expect(query.getAll("account_id")).toEqual(["1", "2"]);
    expect(Object.fromEntries(query)).toMatchObject({ q: "food 450", lowest: "100", kind: "EXPENSE", category_id: "c1", limit: "30" });
  });
  expect(await screen.findByRole("tab", { name: "Mutual funds 3" })).toBeInTheDocument();

  await userEvent.click(screen.getByRole("tab", { name: /Mutual funds/ }));
  expect(await screen.findByText(/Nothing here fits/)).toBeInTheDocument();
  expect(asked(sent, "GET /transactions").getAll("account_id")).toEqual(["1", "2"]);
  expect(asked(sent, "GET /transactions").get("q")).toBe("food 450");
  expect(screen.queryByRole("combobox", { name: "Categories" })).not.toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByText("Every fund you buy or sell is listed here")).toBeInTheDocument();
  expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("");
});

test("income can be narrowed down by every category, and a transfer has none", async () => {
  fakeApi(API);
  show(<TransactionsPage />);
  await screen.findByText("Swiggy");
  await choose(screen.getByRole("combobox", { name: "Type" }), "Income");
  await userEvent.click(screen.getByRole("combobox", { name: "Categories" }));
  const names = within(screen.getByRole("listbox")).getAllByRole("option");
  expect(names.map((item) => item.textContent)).toEqual(["All categories", "Food", "Salary"]);
  await userEvent.keyboard("{Escape}");
  await choose(screen.getByRole("combobox", { name: "Type" }), "Transfers");
  expect(screen.queryByRole("combobox", { name: "Categories" })).not.toBeInTheDocument();
});

test.each([
  ["Stocks", "GET /stocks/transactions", "kind", "STOCK"],
  ["ETFs", "GET /stocks/transactions", "kind", "ETF"],
  ["Fixed deposits", "GET /investments/transactions", "fixed_deposits", "true"],
  ["Other assets", "GET /investments/transactions", "fixed_deposits", "false"],
])("%s have a tab of their own", async (name, call, key, value) => {
  const sent = fakeApi(API);
  show(<TransactionsPage />);
  await userEvent.click(screen.getByRole("tab", { name }));
  await waitFor(() => expect(sent.some((item) => item.call === call)).toBe(true));
  expect(asked(sent, call).get(key)).toBe(value);
});

test("a bank transaction is deleted by holding, and everything is loaded again", async () => {
  const sent = fakeApi({ ...API, "DELETE /entries/e1": null });
  show(<TransactionsPage />);
  await screen.findByText("Swiggy");
  const before = sent.filter((item) => item.call === "GET /accounts").length;
  await hold("Actions for Swiggy, 5 Jan 2024", "Hold to delete");
  await waitFor(() => expect(sent.some((item) => item.call === "DELETE /entries/e1")).toBe(true));
  await waitFor(() => expect(sent.filter((item) => item.call === "GET /accounts").length).toBeGreaterThan(before));
});

test("deleting says what goes along, and interest can't be deleted by itself", async () => {
  const rows = [DEPOSIT, { ...DEPOSIT, what: "INTEREST", direction: "OUT", on: "2024-04-10", removes: null }];
  const sent = fakeApi({
    ...API,
    "GET /investments/transactions": list(...rows),
    "DELETE /investments/i1": () => new Response(JSON.stringify({ detail: "Not now" }), { status: 409 }),
  });
  show(<TransactionsPage />);
  await userEvent.click(screen.getByRole("tab", { name: "Fixed deposits" }));
  await userEvent.click(await screen.findByRole("button", { name: "Actions for Holiday money, interest on 10 Apr 2024" }));
  expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Open"]);
  await userEvent.keyboard("{Escape}");
  await hold("Actions for Holiday money, deposited on 10 Jan 2024", "Hold to delete the whole deposit");
  expect(await screen.findByRole("alert")).toHaveTextContent("Not now");
  expect(sent.some((item) => item.call === "DELETE /investments/i1")).toBe(true);
});

test("a link opens the right tab with only that day, and frames the transaction", async () => {
  const sale = {
    id: "t7",
    scheme_code: 100,
    scheme_name: "Alpha Fund",
    txn_type: "SELL",
    txn_date: "2025-11-14",
    nav_date: "2025-11-14",
    nav: "10",
    nav_is_custom: false,
    amount: "1000.00",
    units: "100",
    sip_id: null,
    account_id: null,
  };
  const sent = fakeApi({
    "GET /accounts": [],
    "GET /transactions": { total: 2, items: [{ ...sale, id: "t6", scheme_name: "Beta Fund" }, sale] },
  });
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      <MemoryRouter initialEntries={["/transactions"]}>
        <Link to="/transactions?kind=funds&on=2025-11-14&show=t7">Show that sale</Link>
        <TransactionsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByText("Show that sale")); // also from the page itself
  const row = (await screen.findByText("Alpha Fund")).closest("tr")!;
  expect(row).toHaveAttribute("aria-current", "true");
  expect(screen.getByText("Beta Fund").closest("tr")).not.toHaveAttribute("aria-current");
  const asked = new URL(sent.findLast((item) => item.call === "GET /transactions")!.url, "http://test").searchParams;
  expect([asked.get("since"), asked.get("until")]).toEqual(["2025-11-14", "2025-11-14"]);
});
