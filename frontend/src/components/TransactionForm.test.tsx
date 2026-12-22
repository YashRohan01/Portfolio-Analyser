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

afterEach(() => vi.unstubAllGlobals());

test("adds a purchase: find a fund, see its NAV, save", async () => {
  const sent = fakeApi({
    "GET /mf/search": [FUND],
    "GET /transactions/nav": { nav: "25", nav_date: "2020-01-06" },
    "POST /transactions": { id: 1 },
  });
  const closed = vi.fn();
  show(<TransactionForm onClose={closed} />);
  const save = screen.getByRole("button", { name: "Save transaction" });
  expect(save).toBeDisabled();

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
    units: null,
  });
});

test("shows why a sale was refused and keeps the form open", async () => {
  fakeApi({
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
