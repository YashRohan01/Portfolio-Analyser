import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import { SearchPage } from "../pages/SearchPage";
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
    "GET /mf/houses": [],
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

test("every result has a logo, also a company that only its ISIN leads to", async () => {
  open({
    "GET /portfolio/holdings": { total: 1, items: [{ ...HELD, ref: "ITC.NS", name: "ITC Limited", issuer: "ITC Limited" }], held: 1, categories: [] },
    "GET /mf/houses": [{ name: "Tata Mutual Fund", count: 120 }],
    "GET /stocks/search": [
      { ...stock("ITC.NS", "ITC Limited"), isin: "INE154A01025" },
      { ...stock("HUL.NS", "Hindustan Unilever Limited"), isin: "INE030A01027" },
    ],
    "GET /logos/source": { client_id: "id" },
  });
  await userEvent.click(screen.getByRole("button", { name: "Search" }));
  await userEvent.type(screen.getByLabelText("Search funds, stocks and ETFs"), "tata");
  const picture = async (name: RegExp) => (await screen.findByRole("link", { name })).querySelector(".logo img")?.getAttribute("src");
  expect(await picture(/Tata AMC/)).toContain("/tata/default.svg");
  expect(await picture(/Tata Small Cap/)).toContain("/tata/default.svg");
  await waitFor(async () => expect(await picture(/Hindustan Unilever/)).toContain("/isin/INE030A01027/"));
  expect(await picture(/ITC Limited/)).toContain("/isin/INE154A01025/");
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

test("the name of a fund house suggests the whole house first", async () => {
  open({ "GET /mf/houses": [{ name: "Tata Mutual Fund", count: 120 }] });
  await userEvent.click(screen.getByRole("button", { name: "Search" }));
  await userEvent.type(screen.getByLabelText("Search funds, stocks and ETFs"), "tata");
  const house = await screen.findByRole("link", { name: /Tata AMC/ });
  expect(house).toHaveAttribute("href", "/search?house=Tata%20Mutual%20Fund");
  expect(house).toHaveTextContent("All 120 funds");
  await screen.findByRole("link", { name: /Tata Power/ });
  expect(screen.getAllByRole("link")[0]).toBe(house);
});

test("a fund house has a page with all of its funds, narrowed by words", async () => {
  const sent = fakeApi({ "GET /mf/search": { total: 1, items: [FUND] } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={["/search?house=Tata%20Mutual%20Fund"]}>
        <SearchPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("link", { name: "Tata Small Cap Fund" })).toHaveAttribute("href", "/funds/5");
  expect(screen.getByRole("heading", { name: "Tata AMC" })).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Search in these funds"), "small");
  await waitFor(() => expect(new URL(sent.at(-1)!.url, "http://x").searchParams.get("q")).toBe("small"));
  expect(new URL(sent.at(-1)!.url, "http://x").searchParams.get("house")).toBe("Tata Mutual Fund");
});
