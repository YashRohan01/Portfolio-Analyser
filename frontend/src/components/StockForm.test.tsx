import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { fakeApi, show } from "../test/render";
import { StockForm } from "./StockForm";

const STOCK = { symbol: "ACME.NS", name: "Acme Limited", exchange: "NSE", kind: "STOCK", sector: "Industrials" };

afterEach(() => vi.unstubAllGlobals());

test("finds a stock, offers its closing price and adds the charges to the cost", async () => {
  const sent = fakeApi({
    "GET /stocks/search": [STOCK],
    "GET /stocks/quote": { price: "100.500000", price_date: "2023-03-03" },
    "POST /stocks/transactions": { id: 1 },
  });
  const closed = vi.fn();
  show(<StockForm onClose={closed} />);
  await userEvent.type(screen.getByLabelText("Stock or ETF"), "acme");
  await userEvent.click(await screen.findByText("Acme Limited"));
  expect(sent.filter((item) => item.call === "GET /stocks/search")).toHaveLength(1); // not one per letter
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2023-03-05" } });
  expect(await screen.findByText("Closed at 100.50 on 3 Mar 2023")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Use the closing price" }));
  await userEvent.type(screen.getByLabelText("Shares"), "10");
  await userEvent.type(screen.getByLabelText("Charges (₹, optional)"), "20");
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
    "GET /stocks/quote": { price: "100", price_date: "2023-03-01" },
    "POST /stocks/transactions": () => new Response(JSON.stringify({ detail: "Only 5 are held" }), { status: 409 }),
  });
  const closed = vi.fn();
  show(<StockForm stock={STOCK} onClose={closed} />);
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2023-03-01" } });
  await userEvent.type(screen.getByLabelText("Shares"), "10");
  await userEvent.type(screen.getByLabelText("Price per share (₹)"), "100");
  await userEvent.type(screen.getByLabelText("Charges (₹, optional)"), "20");
  expect(screen.getByText("₹980.00")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save transaction" }));
  expect(await screen.findByText("Only 5 are held")).toBeInTheDocument();
  expect(closed).not.toHaveBeenCalled();
});

test("still works when Yahoo has no price for the day", async () => {
  fakeApi({ "GET /stocks/quote": () => new Response(JSON.stringify({ detail: "Yahoo is not answering" }), { status: 503 }) });
  show(<StockForm stock={STOCK} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2023-03-01" } });
  await userEvent.type(screen.getByLabelText("Shares"), "10");
  await userEvent.type(screen.getByLabelText("Price per share (₹)"), "100");
  expect(await screen.findByText("Yahoo is not answering")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save transaction" })).toBeEnabled();
});
