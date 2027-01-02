import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import type { Wealth, WealthPart } from "../api/wealth";
import { ACCOUNT } from "../test/accounts";
import { fakeApi, show } from "../test/render";
import { SipPage } from "./SipPage";
import { toSlices, WealthPage } from "./WealthPage";

afterEach(() => vi.unstubAllGlobals());

const part = (group: WealthPart["group"], kind: string, name: string, value: string, ref = name): WealthPart => ({
  group,
  kind,
  name,
  value,
  ref,
});
const PARTS = [
  part("LOANS", "LOAN", "Car loan", "-310000"),
  part("ACCOUNTS", "SALARY", "HDFC", "100000", "1"),
  part("INVESTMENTS", "MUTUAL_FUND", "Alpha Fund", "60000", "100"),
  part("INVESTMENTS", "MUTUAL_FUND", "Beta Fund", "40000", "200"),
  part("CARDS", "CREDIT_CARD", "Regalia", "-22000", "2"),
];
const WEALTH: Wealth = {
  total: "-132000",
  accounts: "100000",
  investments: "100000",
  cards: "22000",
  loans: "310000",
  change: "12500",
  newly_added: "0",
  month: { since: "2024-03-01", income: "85000", spent: "42500", invested: "17000", left: "25500" },
  parts: PARTS,
  attention: [
    { kind: "SIP", text: "Your ₹5,000 SIP in Alpha Fund is due in 3 days and HDFC has ₹3,200.", is_urgent: true, ref: "9" },
    { kind: "CATEGORY", text: "4 transactions have no category.", is_urgent: false, ref: null },
  ],
};
const EMPTY: Wealth = {
  ...WEALTH,
  ...{ total: "0", accounts: "0", investments: "0", cards: "0", loans: "0", change: "0", parts: [], attention: [] },
};
const LOAN = {
  id: "5",
  name: "Car loan",
  lender: "Axis Bank",
  emi: "9500.00",
  emi_day: 24,
  account_id: "1",
  account_name: "HDFC",
  owed: "310000.00",
  updated_on: "2024-01-10",
  next_due: "2099-01-24",
};
const spent = (name: string, amount: string) => ({ ref: "1", name, amount, share: 1, previous: "0" });
const SPENDING = {
  total: "42500",
  by_category: [spent("Home", "42500")],
  by_payee: [spent("House rent", "42500")],
  by_account: [spent("HDFC", "42500")],
};
const API = {
  "GET /accounts": [ACCOUNT],
  "GET /wealth": WEALTH,
  "GET /wealth/timeline": [{ date: "2024-03-01", accounts: 1, investments: 2, owed: 0, total: 3 }],
  "GET /entries/spending": SPENDING,
  "GET /loans": [LOAN],
  "GET /voice": { enabled: false, max_seconds: 30, sent_to: ["NVIDIA", "Groq"] },
};

test("parts are added up by type, or one by one", () => {
  const owned = PARTS.filter((item) => Number(item.value) > 0);
  expect(toSlices(owned, "kind")).toEqual([
    { name: "Salary account", value: "100000", share: "0.5" },
    { name: "Mutual funds", value: "100000", share: "0.5" },
  ]);
  expect(toSlices(owned, "name").map((item) => item.name)).toEqual(["HDFC", "Alpha Fund", "Beta Fund"]);
});

test("the page shows the total, this month and what is owed", async () => {
  fakeApi(API);
  show(<WealthPage />);
  expect(await screen.findByText("−₹1,32,000")).toBeInTheDocument();
  expect(screen.getByText("+₹12,500")).toBeInTheDocument();
  expect(screen.getByText("You owe ₹3,32,000")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Mar 2024 so far" })).toBeInTheDocument();
  expect(screen.getByText("₹25,500")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Regalia" })).toHaveAttribute("href", "/accounts/2");
  expect(screen.queryByText(/aren't counted as a change/)).not.toBeInTheDocument();
});

test("what needs attention leads to the place where it is settled", async () => {
  fakeApi(API);
  show(<WealthPage />);
  const urgent = (await screen.findByText(/HDFC has ₹3,200/)).closest("li")!;
  expect(urgent).toHaveClass("urgent");
  expect(within(urgent).getByRole("link")).toHaveAttribute("href", "/sips/9");
  expect(screen.getByRole("link", { name: "Sort them" })).toHaveAttribute("href", "/spending");
});

test("a long list of things to do starts short", async () => {
  const attention = Array.from({ length: 7 }, (_, index) => ({
    kind: "SAVINGS" as const,
    text: `Thing ${index}`,
    is_urgent: false,
    ref: String(index),
  }));
  fakeApi({ ...API, "GET /wealth": { ...WEALTH, attention } });
  show(<WealthPage />);
  expect(await screen.findByText("Thing 4")).toBeInTheDocument();
  expect(screen.queryByText("Thing 5")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Show all 7" }));
  expect(screen.getByText("Thing 6")).toBeInTheDocument();
});

test("spending can be split by category, payee and account", async () => {
  fakeApi(API);
  show(<WealthPage />);
  expect(await screen.findByText("Home")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Payee" }));
  expect(screen.getByText("House rent")).toBeInTheDocument();
});

test("a month in which more went out says so", async () => {
  fakeApi({ ...API, "GET /wealth": { ...WEALTH, newly_added: "500", month: { ...WEALTH.month, invested: "-2000", left: "-700" } } });
  show(<WealthPage />);
  expect(await screen.findByText("More went out than came in")).toBeInTheDocument();
  expect(screen.getByText("₹700")).toBeInTheDocument();
  expect(screen.getByText("Back from investments")).toBeInTheDocument();
  expect(screen.getByText(/aren't counted as a change/)).toBeInTheDocument();
});

test("a new user is told where to start", async () => {
  fakeApi({ ...API, "GET /accounts": [], "GET /wealth": EMPTY, "GET /loans": [] });
  show(<WealthPage />);
  expect(await screen.findByText("Start with what you have")).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Add account" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add transaction" })).not.toBeInTheDocument();
});

test("a link to the loans opens them", async () => {
  const attention = [{ kind: "EMI" as const, text: "Your EMI is due tomorrow.", is_urgent: true, ref: "5" }];
  fakeApi({ ...API, "GET /wealth": { ...WEALTH, attention } });
  show(<WealthPage />);
  const fold = (await screen.findByText(/owed on Car loan/)).closest("details")!;
  expect(fold).not.toHaveAttribute("open");
  await userEvent.click(screen.getByRole("button", { name: "See loans" }));
  expect(fold).toHaveAttribute("open");
  expect(await screen.findByRole("button", { name: "Actions for Car loan" })).toBeInTheDocument();
});

test("a loan is added with what is owed", async () => {
  const sent = fakeApi({ ...API, "GET /loans": [], "POST /loans": null });
  show(<WealthPage />);
  await userEvent.click(await screen.findByText("Loans"));
  await userEvent.click(screen.getByRole("button", { name: "Add loan" }));
  const form = within(screen.getByRole("dialog"));
  await userEvent.type(form.getByLabelText("Name"), "Home loan");
  await userEvent.type(form.getByLabelText("Amount owed (₹)"), "500000");
  await userEvent.click(form.getByRole("button", { name: "Continue" }));
  await userEvent.type(form.getByLabelText("EMI day, optional"), "3");
  expect(form.getByRole("button", { name: "Save loan" })).toHaveAccessibleDescription("Fill in to continue: EMI");
  await userEvent.type(form.getByLabelText("EMI (₹)"), "8000");
  await userEvent.click(form.getByRole("button", { name: "Save loan" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /loans")?.body).toMatchObject({
      name: "Home loan",
      lender: null,
      owed: "500000",
      emi: "8000",
      emi_day: 3,
      account_id: "1",
    }),
  );
});

test("what is owed on a loan is updated by itself", async () => {
  const sent = fakeApi({ ...API, "PUT /loans/5/owed": null });
  show(<WealthPage />);
  await userEvent.click(await screen.findByText(/owed on Car loan/));
  await userEvent.click(screen.getByRole("button", { name: "Actions for Car loan" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Update amount owed" }));
  await userEvent.type(screen.getByLabelText("Amount owed (₹)"), "301000");
  fireEvent.change(screen.getByLabelText("On"), { target: { value: "2024-02-10" } });
  await userEvent.click(screen.getByRole("button", { name: "Save amount" }));
  await waitFor(() => expect(sent.find((item) => item.call === "PUT /loans/5/owed")?.body).toEqual({ owed: "301000", on: "2024-02-10" }));
});

// ---------- The account of a SIP ----------

const SIP = {
  id: "9",
  scheme_code: 100,
  scheme_name: "Alpha Fund",
  amount: "5000.00",
  frequency: "Every month",
  start_date: "2024-01-05",
  end_date: null,
  status: "ACTIVE",
  next_date: null,
  posted_count: 0,
  invested: "0",
  units: "0",
  value: "0",
  account_id: null,
  account_name: null,
  kind: "FUND",
  held_units: "0",
  average_price: null,
  price: "12.5",
  price_date: "2024-03-01",
  next_purchase: null,
  skipped_before: [],
};

const NEXT = { id: "23", sequence: 2, date: "2090-03-05", amount: "5000.00", status: "SCHEDULED", nav: null, units: null, nav_date: null };
const INSTALLMENTS = {
  total: 2,
  before: null,
  after: null,
  first: "2024-01-05",
  last: "2024-02-05",
  items: [
    { id: "21", sequence: 0, date: "2024-01-05", amount: "5000.00", status: "POSTED", nav: "10", units: "500", held_units: "750", nav_date: "2024-01-05" },
    { id: "22", sequence: 1, date: "2024-02-05", amount: "5000.00", status: "FAILED", nav: null, units: null, nav_date: null },
  ],
};

function showSip(answers: Record<string, unknown>) {
  const sent = fakeApi({ "GET /accounts": [ACCOUNT], ...answers });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/sips/9"]}>
        <Routes>
          <Route path="/sips/:id" element={<SipPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return sent;
}

test("a SIP from before there were accounts asks once which one pays", async () => {
  const sent = showSip({ "GET /sips/9": SIP, "PATCH /sips/9": SIP });
  await userEvent.click(await screen.findByRole("button", { name: "Choose it" }));
  await userEvent.click(screen.getByRole("button", { name: "Save account" }));
  await userEvent.click(await screen.findByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(sent.find((item) => item.call === "PATCH /sips/9")?.body).toEqual({ account_id: "1" }));
});

test("a SIP with an account names it and doesn't ask", async () => {
  showSip({ "GET /sips/9": { ...SIP, account_id: "1", account_name: "HDFC" } });
  expect(await screen.findByRole("link", { name: "HDFC" })).toHaveAttribute("href", "/accounts/1");
  expect(screen.queryByRole("button", { name: "Choose it" })).not.toBeInTheDocument();
});

test("a purchase the bank didn't pay is marked, and can come back", async () => {
  const sent = showSip({
    "GET /sips/9": SIP,
    "GET /sips/9/installments": INSTALLMENTS,
    "PATCH /sips/9/installments": SIP,
  });
  expect(await screen.findByText("Bank didn't pay")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Actions for 5 Jan 2024" }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Bank didn't pay it" }));
  await waitFor(() => expect(sent.find((item) => item.call === "PATCH /sips/9/installments")?.body).toEqual({ ids: ["21"], failed: true }));
  await userEvent.click(screen.getByRole("button", { name: "Actions for 5 Feb 2024" }));
  expect(screen.queryByRole("menuitem", { name: "Bank didn't pay it" })).not.toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Bring back" })).toBeInTheDocument();
});

test("a SIP shows only the next purchase, which can be skipped", async () => {
  const sent = showSip({
    "GET /sips/9": { ...SIP, next_purchase: NEXT },
    "GET /sips/9/installments": INSTALLMENTS,
    "PATCH /sips/9/installments": SIP,
  });
  const card = (await screen.findByRole("heading", { name: "Next purchase" })).closest("section")!;
  expect(within(card).getByText("5 Mar 2090")).toBeInTheDocument();
  await waitFor(() => expect(document.querySelector(".ghost")).toBeNull());
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  await userEvent.click(within(card).getByRole("button", { name: "Skip this one" }));
  await waitFor(() => expect(sent.find((item) => item.call === "PATCH /sips/9/installments")?.body).toEqual({ ids: ["23"], skipped: true }));
});

test("a skipped purchase can be brought back", async () => {
  const sent = showSip({
    "GET /sips/9": { ...SIP, next_purchase: NEXT, skipped_before: [{ ...NEXT, id: "24", date: "2090-02-05", status: "SKIPPED" }] },
    "PATCH /sips/9/installments": SIP,
  });
  await userEvent.click(await screen.findByRole("button", { name: "Bring back 5 Feb 2090" }));
  await waitFor(() => expect(sent.find((item) => item.call === "PATCH /sips/9/installments")?.body).toEqual({ ids: ["24"], skipped: false }));
});

test("a SIP shows all that is owned, the current price and the average paid", async () => {
  showSip({
    "GET /sips/9": { ...SIP, units: "500", held_units: "750", average_price: "9.8" },
    "GET /sips/9/installments": INSTALLMENTS,
  });
  const figure = async (name: string) => (await screen.findByText(name, { selector: "dt" })).parentElement;
  expect(await figure("You own in total")).toHaveTextContent("750 units500 units bought by this SIP");
  expect(await figure("Current price")).toHaveTextContent("₹12.50");
  expect(await figure("Your average price")).toHaveTextContent("₹9.80");
  expect(await screen.findByRole("cell", { name: "750" })).toHaveAttribute("data-label", "Total units");
});
