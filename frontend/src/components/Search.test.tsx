import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { fakeApi, show } from "../test/render";
import { Page } from "./Layout";
import { Search } from "./Search";

afterEach(() => vi.unstubAllGlobals());

const HELD = { asset_type: "STOCK", ref: "TATA.NS", name: "Tata Steel", category: "Steel" };
const FUND = { scheme_code: 5, scheme_name: "Tata Small Cap Fund", fund_house: "Tata Mutual Fund" };
const stock = (symbol: string, name: string, kind = "STOCK") => ({ symbol, name, kind, exchange: "NSE", sector: null });

function open(answers = {}) {
  fakeApi({
    "GET /portfolio/holdings": { total: 1, items: [HELD], held: 1, categories: [] },
    "GET /mf/search": { total: 1, items: [FUND] },
    "GET /stocks/search": [stock("TATA.NS", "Tata Steel"), stock("TATAPOWER.NS", "Tata Power"), stock("TGOLD.NS", "Tata Gold", "ETF")],
    ...answers,
  });
  show(<Search />);
}

test("finds holdings, funds, stocks and ETFs at once, and nothing twice", async () => {
  open();
  await userEvent.click(screen.getByRole("button", { name: "Search" }));
  await userEvent.type(screen.getByLabelText("Search funds, stocks and ETFs"), "tata");
  expect(await screen.findByRole("link", { name: /Tata Power/ })).toHaveAttribute("href", "/stocks/TATAPOWER.NS");
  expect(screen.getByRole("link", { name: /Tata Small Cap/ })).toHaveAttribute("href", "/funds/5");
  expect(screen.getByRole("link", { name: /Tata Gold/ })).toHaveTextContent("ETF");
  await waitFor(() => expect(screen.getAllByRole("link", { name: /Tata Steel/ })).toHaveLength(1));
  expect(screen.getByRole("link", { name: "See all results" })).toHaveAttribute("href", "/search?q=tata");
});

test("one source that fails does not hide the others", async () => {
  open({ "GET /stocks/search": () => new Response(JSON.stringify({ detail: "Yahoo is not answering" }), { status: 503 }) });
  await userEvent.click(screen.getByRole("button", { name: "Search" }));
  await userEvent.type(screen.getByLabelText("Search funds, stocks and ETFs"), "tata");
  expect(await screen.findByText("Yahoo is not answering")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Tata Small Cap/ })).toBeInTheDocument();
});

test("the search comes before the page's own buttons", () => {
  fakeApi({});
  show(
    <Page title="Dashboard" actions={<button type="button">Add transaction</button>}>
      -
    </Page>,
  );
  const search = screen.getByRole("button", { name: "Search" });
  const add = screen.getByRole("button", { name: "Add transaction" });
  expect(search.compareDocumentPosition(add) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
