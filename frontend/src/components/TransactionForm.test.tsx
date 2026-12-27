import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { fakeApi, show } from "../test/render";
import { TransactionForm } from "./TransactionForm";

const FUND = {
  scheme_code: 100,
  scheme_name: "Alpha Fund",
  fund_house: "A",
  category: "C",
  latest_nav: "30",
  latest_nav_date: "2024-01-31",
};

const HELD = { units: "120.5", value: "350000" };
const OWNED = { asset_type: "MUTUAL_FUND", ref: "100", name: "Alpha Fund", category: "C", issuer: "A", ...HELD };

afterEach(() => vi.unstubAllGlobals());

test("adds a purchase: find a fund, see its NAV, save", async () => {
  const sent = fakeApi({
    "GET /mf/search": { total: 1, items: [FUND] },
    "GET /transactions/nav": { nav: "25", nav_date: "2020-01-06" },
    "POST /transactions": { id: "1" },
  });
  const closed = vi.fn();
  show(<TransactionForm onClose={closed} />);
  const save = screen.getByRole("button", { name: "Save transaction" });
  await waitFor(() => expect(save).toHaveAccessibleDescription("Fill in to continue: Fund Date Amount"));

  await userEvent.type(screen.getByLabelText("Fund"), "alpha");
  await userEvent.click(await screen.findByText("Alpha Fund"));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2020-01-04" } });
  expect(await screen.findByText(/NAV 25\.00 from 6 Jan 2020, the next working day/)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "1000");
  expect(screen.getByText("About 40 units")).toBeInTheDocument();
  await userEvent.click(save);

  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(sent.find((item) => item.call === "POST /transactions")?.body).toEqual({
    scheme_code: 100,
    txn_type: "BUY",
    txn_date: "2020-01-04",
    amount: "1000",
    invested: null,
    units: null,
    nav: null,
    account_id: null,
  });
});

test("shows why a sale was refused and keeps the form open", async () => {
  fakeApi({
    "GET /portfolio/mutual-funds/100": HELD,
    "GET /transactions/nav": { nav: "25", nav_date: "2020-01-06" },
    "POST /transactions": () => new Response(JSON.stringify({ detail: "Only 5 are held" }), { status: 409 }),
  });
  const closed = vi.fn();
  show(<TransactionForm fund={FUND} onClose={closed} />);
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2020-01-06" } });
  await userEvent.type(screen.getByLabelText("Units"), "9");
  await userEvent.click(screen.getByRole("button", { name: "Save transaction" }));
  expect(await screen.findByText("Only 5 are held")).toBeInTheDocument();
  expect(closed).not.toHaveBeenCalled();
});

test("takes a price of your own and works out the units from it", async () => {
  const sent = fakeApi({ "GET /transactions/nav": { nav: "25", nav_date: "2020-01-06" }, "POST /transactions": { id: "1" } });
  show(<TransactionForm fund={FUND} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2020-01-06" } });
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "1000");
  await userEvent.type(screen.getByLabelText("Price per unit (₹), optional"), "20");
  expect(screen.getByText("About 50 units")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save transaction" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /transactions")?.body).toMatchObject({ nav: "20", units: null }));
});

const EXISTING = {
  id: "5",
  scheme_code: 100,
  scheme_name: "Alpha Fund",
  txn_type: "BUY" as const,
  txn_date: "2020-01-06",
  amount: "1000.00",
  invested: "1000.00",
  nav: "25.000000",
  nav_is_custom: false,
  nav_date: "2020-01-06",
  units: "40.000000",
  sip_id: null,
  account_id: null,
};

test("changing the amount of a saved purchase drops its old units", async () => {
  const sent = fakeApi({ "GET /transactions/nav": { nav: "25", nav_date: "2020-01-06" }, "PUT /transactions/5": { id: "5" } });
  show(<TransactionForm existing={EXISTING} onClose={vi.fn()} />);
  expect(screen.getByLabelText("Units, optional")).toHaveValue("40");
  await userEvent.clear(screen.getByLabelText("Amount (₹)"));
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "2000");
  expect(screen.getByLabelText("Units, optional")).toHaveValue("");
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /transactions/5")?.body).toMatchObject({ amount: "2000", units: null }),
  );
});

test("ticking the SIP box goes on at once, however little is filled in", async () => {
  const sent = fakeApi({ "GET /transactions/nav": { nav: "25", nav_date: "2020-01-06" } });
  const recurring = vi.fn();
  show(<TransactionForm fund={FUND} onClose={vi.fn()} onRecurring={recurring} />);
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2020-01-06" } });
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "1000");
  await userEvent.click(screen.getByRole("checkbox", { name: /Make this a recurring SIP/ }));
  expect(recurring).toHaveBeenCalledWith({ fund: FUND, amount: "1000", date: "2020-01-06", nav: null, units: null, account_id: null });
  expect(sent.some((item) => item.call.startsWith("POST"))).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
});

test("a sale needs the amount or the units, and says so as one thing", async () => {
  fakeApi({ "GET /portfolio/mutual-funds/100": HELD });
  show(<TransactionForm fund={FUND} onClose={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2020-01-06" } });
  const save = screen.getByRole("button", { name: "Save transaction" });
  expect(save).toHaveAccessibleDescription("Fill in to continue: Amount or units");
  expect(screen.getByLabelText("Amount (₹)")).toBeRequired();
  expect(screen.getByLabelText("Units")).toBeRequired();
  await userEvent.type(screen.getByLabelText("Units"), "4");
  expect(save).not.toHaveAttribute("aria-disabled");
  expect(screen.getByLabelText("Amount (₹)")).not.toBeRequired();
});

test("stamp duty is taken out of a purchase, and what was invested can be typed", async () => {
  const sent = fakeApi({
    "GET /transactions/nav": { nav: "10", nav_date: "2024-01-10" },
    "POST /transactions": { id: "1" },
  });
  show(<TransactionForm fund={FUND} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value: "2024-01-10" },
  });
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "3000");
  expect(await screen.findByText("₹2,999.85 invested after ₹0.15 stamp duty, about 299.985 units")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Invested after stamp duty (₹), optional"), "2999.50");
  expect(screen.getByText("₹2,999.50 invested after ₹0.50 stamp duty, about 299.95 units")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save transaction" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /transactions")?.body).toMatchObject({ amount: "3000", invested: "2999.50" }),
  );
});

test("a saved purchase keeps what was invested until its amount changes", async () => {
  fakeApi({ "GET /transactions/nav": { nav: "25", nav_date: "2020-01-06" } });
  show(<TransactionForm existing={EXISTING} onClose={vi.fn()} />);
  const invested = screen.getByLabelText("Invested after stamp duty (₹), optional");
  expect(invested).toHaveValue("1,000");
  await userEvent.type(screen.getByLabelText("Price per unit (₹), optional"), "20");
  expect(invested).toHaveValue("1,000");
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "1");
  expect(invested).toHaveValue("");
});

test("a sale offers only the funds that are owned", async () => {
  const sent = fakeApi({
    "GET /portfolio/holdings": (_: unknown, url: URL) => {
      const items = "alpha fund".includes(url.searchParams.get("q") ?? "") ? [OWNED] : [];
      return { total: items.length, items, held: 1, categories: [] };
    },
    "GET /portfolio/mutual-funds/100": HELD,
    "POST /transactions": { id: "1" },
  });
  show(<TransactionForm onClose={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  await userEvent.click(screen.getByRole("combobox", { name: "Fund" }));
  expect(await screen.findByText("120.5 units, worth ₹3,50,000")).toBeInTheDocument(); // without typing anything
  expect(new URL(sent.find((item) => item.call === "GET /portfolio/holdings")!.url, "http://test").search).toBe(
    "?asset_type=MUTUAL_FUND&state=open",
  );
  await userEvent.type(screen.getByRole("combobox", { name: "Fund" }), "beta");
  expect(await screen.findByText("None of the mutual funds you own match those words.")).toBeInTheDocument();
  await userEvent.clear(screen.getByRole("combobox", { name: "Fund" }));
  await userEvent.click(await screen.findByText("Alpha Fund"));
  expect(await screen.findByText("You own 120.5 units, worth ₹3,50,000")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2020-01-06" } });
  await userEvent.type(screen.getByLabelText("Units"), "9");
  await userEvent.click(screen.getByRole("button", { name: "Save transaction" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /transactions")?.body).toMatchObject({ scheme_code: 100, txn_type: "SELL", units: "9" }),
  );
  expect(sent.some((item) => item.call === "GET /mf/search")).toBe(false);
});

test("without any fund the list says that there is nothing to sell", async () => {
  fakeApi({ "GET /portfolio/holdings": { total: 0, items: [], held: 0, categories: [] } });
  show(<TransactionForm onClose={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  await userEvent.click(screen.getByRole("combobox", { name: "Fund" }));
  const warning = "You don't own any mutual funds, so there is nothing to sell. Add a purchase first.";
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(warning));
});

test("a fund that was chosen as a purchase can't be sold when it isn't owned", async () => {
  fakeApi({ "GET /portfolio/holdings": { total: 1, items: [{ ...OWNED, ref: "7", name: "Other" }], held: 1, categories: [] } });
  show(<TransactionForm fund={FUND} onClose={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  expect(await screen.findByText(/You don't own this, so you can't sell it/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save transaction" })).toHaveAttribute("aria-disabled", "true");
});
