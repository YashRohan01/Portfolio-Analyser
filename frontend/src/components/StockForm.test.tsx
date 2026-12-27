import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { fakeApi, show } from "../test/render";
import { choose } from "../test/choose";
import { StockForm } from "./StockForm";

const STOCK = { symbol: "ACME.NS", name: "Acme Limited", exchange: "NSE", kind: "STOCK", sector: "Industrials" };

afterEach(() => vi.unstubAllGlobals());

test("finds a stock, offers the price of another day and adds the charges to the cost", async () => {
  const sent = fakeApi({
    "GET /stocks/search": [STOCK],
    "GET /stocks/quote": { price: "100.500000", price_date: "2023-03-03", price_at: "OPEN" },
    "POST /stocks/transactions": { id: "1" },
  });
  const closed = vi.fn();
  show(<StockForm onClose={closed} />);
  await userEvent.type(screen.getByLabelText("Stock or ETF"), "acme");
  await userEvent.click(await screen.findByText("Acme Limited"));
  expect(sent.filter((item) => item.call === "GET /stocks/search")).toHaveLength(1); // not one per letter
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2023-03-05" } });
  expect(await screen.findByText("Opened at 100.50 on 3 Mar 2023")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: /^Use .*100.50$/ }));
  await userEvent.type(screen.getByLabelText("Shares"), "10");
  await userEvent.type(screen.getByLabelText("Charges (₹), optional"), "20");
  expect(screen.getByText("₹1,025.00")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save transaction" }));

  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(sent.find((item) => item.call === "POST /stocks/transactions")?.body).toEqual({
    symbol: "ACME.NS",
    txn_type: "BUY",
    trade_date: "2023-03-05",
    quantity: 10,
    price: "100.5",
    charges: "20",
    account_id: null,
  });
});

test("charges reduce what a sale pays, and a refusal keeps the form open", async () => {
  fakeApi({
    "GET /portfolio/stocks/ACME.NS": { units: "15", value: "1500" },
    "GET /stocks/quote": { price: "100", price_date: "2023-03-01", price_at: "OPEN" },
    "POST /stocks/transactions": () => new Response(JSON.stringify({ detail: "Only 5 are held" }), { status: 409 }),
  });
  const closed = vi.fn();
  show(<StockForm stock={STOCK} onClose={closed} />);
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2023-03-01" } });
  await userEvent.type(screen.getByLabelText("Shares"), "10");
  await waitFor(() => expect(screen.getByLabelText("Price per share (₹)")).toHaveValue("100")); // filled in
  await userEvent.type(screen.getByLabelText("Charges (₹), optional"), "20");
  expect(screen.getByText("₹980.00")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save transaction" }));
  expect(await screen.findByText("Only 5 are held")).toBeInTheDocument();
  expect(closed).not.toHaveBeenCalled();
});

test("still works when Yahoo has no price for the day", async () => {
  fakeApi({ "GET /stocks/quote": () => new Response(JSON.stringify({ detail: "Yahoo is not answering" }), { status: 503 }) });
  show(<StockForm stock={STOCK} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2023-03-01" } });
  expect(await screen.findByText("Yahoo is not answering")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Shares"), "10");
  await userEvent.type(screen.getByLabelText("Price per share (₹)"), "100");
  expect(screen.getByRole("button", { name: "Save transaction" })).toBeEnabled();
});

test("the price follows the time of day, and typing one makes it a custom one", async () => {
  const sent = fakeApi({ "GET /stocks/quote": { price: "101.250000", price_date: "2023-03-01", price_at: "OPEN" } });
  show(<StockForm stock={STOCK} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2023-03-01" } });
  const price = screen.getByLabelText("Price per share (₹)");
  await waitFor(() => expect(price).toHaveValue("101.25"));
  await choose(screen.getByLabelText("Price at"), "Custom time");
  expect(price).toHaveValue("101.25");
  fireEvent.change(screen.getByLabelText("Time (optional)"), { target: { value: "10:15" } });
  expect(await screen.findByText(/There is no 10:15 am price for this day/)).toBeInTheDocument();
  expect(price).toHaveValue("101.25");
  await choose(screen.getByLabelText("Price at"), "Closing price");
  await waitFor(() => expect(sent.filter((item) => item.call === "GET /stocks/quote")).toHaveLength(3));
  await userEvent.clear(price);
  await userEvent.type(price, "99");
  expect(price).toHaveValue("99");
  expect(screen.getByLabelText("Price at")).toHaveTextContent("Custom time");
});

test("a saved price is not replaced when the transaction is opened again", async () => {
  const sent = fakeApi({});
  const existing = {
    id: "1",
    symbol: "ACME.NS",
    name: "Acme Limited",
    txn_type: "BUY" as const,
    trade_date: "2023-03-01",
    quantity: 2,
    price: "98.5",
    charges: "0",
    amount: "197",
    account_id: null,
    sip_id: null,
  };
  show(<StockForm existing={existing} onClose={vi.fn()} />);
  expect(screen.getByLabelText("Price per share (₹)")).toHaveValue("98.5");
  expect(sent.some((item) => item.call === "GET /stocks/quote")).toBe(false);
});
