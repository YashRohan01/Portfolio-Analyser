import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import { ACCOUNT } from "../test/accounts";
import { choose } from "../test/choose";
import { fakeApi } from "../test/render";
import { FundPage } from "./FundPage";

afterEach(() => vi.unstubAllGlobals());

const HOLDING = {
  scheme_code: 100,
  scheme_name: "Flexi Cap Fund",
  units: "100",
  invested: "1000.00",
  average_cost: "10",
  price: "12",
  price_date: "2024-01-31",
  value: "1200.00",
  unrealised_gain: "200.00",
  realised_gain: "0.00",
};
const bought = {
  id: "t1",
  scheme_code: 100,
  scheme_name: "Flexi Cap Fund",
  sip_id: null,
  txn_type: "BUY",
  txn_date: "2024-01-02",
  nav_date: "2024-01-02",
  amount: "1000.00",
  invested: "1000.00",
  nav: "10",
  nav_is_custom: false,
  units: "100",
  account_id: null,
};
const ROWS = [
  { ...bought, id: "t3", txn_type: "SELL", txn_date: "2024-01-20" },
  { ...bought, id: "t2", sip_id: "s1", txn_date: "2024-01-10" },
  bought,
];
const none = { total: 0, items: [] };

test("a fund's transaction history has filters for its type, account, dates and amount", async () => {
  const sent = fakeApi({
    "GET /accounts": [ACCOUNT],
    "GET /portfolio/mutual-funds/100": HOLDING,
    "GET /portfolio/mutual-funds/100/lots": none,
    "GET /portfolio/mutual-funds/100/sales": none,
    "GET /transactions": (_: unknown, url: URL) => (url.searchParams.get("by_sip") === "true" ? none : { total: 3, items: ROWS }),
  });
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={["/funds/100"]}>
        <Routes>
          <Route path="/funds/:scheme" element={<FundPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("heading", { name: "Growth of your investment" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: "Transaction history" }));
  expect(await screen.findByText("3 in total")).toBeInTheDocument();
  const types = within(screen.getByRole("table")).getAllByText(/^(Sold|SIP purchase|Bought)$/);
  expect(types.map((item) => item.textContent)).toEqual(["Sold", "SIP purchase", "Bought"]);
  expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();

  const asked = () => {
    const last = sent.filter((item) => item.call === "GET /transactions").at(-1)!;
    return Object.fromEntries(new URL(last.url, "http://test").searchParams);
  };
  await choose(screen.getByRole("combobox", { name: "Type" }), "Bought");
  await waitFor(() => expect(asked()).toMatchObject({ scheme_code: "100", txn_type: "BUY", by_sip: "false" }));
  await choose(screen.getByRole("combobox", { name: "Accounts" }), "HDFC");
  await userEvent.type(screen.getByLabelText("Amount from (₹)"), "500");
  await waitFor(() => expect(asked()).toMatchObject({ account_id: "1", lowest: "500" }));

  await choose(screen.getByRole("combobox", { name: "Type" }), "SIP purchases");
  expect(await screen.findByText(/Nothing here fits all the filters/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
  expect(await screen.findByText("3 in total")).toBeInTheDocument();
  expect(asked()).toEqual({ scheme_code: "100", limit: "30", offset: "0" });
});
