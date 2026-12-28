import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, test, vi } from "vitest";
import type { StatementLine } from "../api/accounts";
import { AccountCards } from "../components/AccountCards";
import { HOLD_TIME } from "../components/HoldButton";
import { HoldingsTable } from "../components/HoldingsTable";
import { SipList } from "../components/SipList";
import { useStatementActions } from "../components/StatementActions";
import { holdingsOutline, sipsOutline } from "../lib/outlines";
import { forgetPlaces } from "../lib/place";
import { ACCOUNT } from "../test/accounts";
import { fakeApi } from "../test/render";

afterEach(() => {
  forgetPlaces();
  vi.unstubAllGlobals();
});

const [HELD] = holdingsOutline.make({ ...holdingsOutline.first, total: 1 }).items;
const holdings = (asset_type: string, ref: string) => ({
  "GET /portfolio/holdings": { total: 1, held: 1, categories: [], items: [{ ...HELD, asset_type, ref, name: "Alpha" }] },
});

const Address = () => {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
};

function go(ui: React.ReactNode, answers: Record<string, unknown>) {
  const sent = fakeApi(answers);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        {ui}
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return sent;
}

const openMenu = async (name = /^Actions for Alpha/) => userEvent.click(await screen.findByRole("button", { name }));
const choose = (name: string) => userEvent.click(screen.getByRole("menuitem", { name }));
async function hold(button: HTMLElement) {
  fireEvent.pointerDown(button, { button: 0 });
  await new Promise((resolve) => setTimeout(resolve, HOLD_TIME + 50));
}

test("a fund is deleted only after it said what goes with it", async () => {
  const sent = go(<HoldingsTable />, {
    ...holdings("MUTUAL_FUND", "100"),
    "GET /portfolio/mutual-funds/100/contents": { purchases: 4, sales: 1, sips: 1 },
    "DELETE /portfolio/mutual-funds/100": null,
  });
  await openMenu();
  await choose("Delete");
  expect(await screen.findByText("4 purchases, 1 sale and 1 SIP")).toBeInTheDocument();
  expect(sent.some((item) => item.call.startsWith("DELETE"))).toBe(false);
  await hold(screen.getByRole("button", { name: "Hold to delete everything", hidden: true }));
  await waitFor(() => expect(sent.some((item) => item.call === "DELETE /portfolio/mutual-funds/100")).toBe(true));
  await waitFor(() => expect(screen.queryByText("4 purchases, 1 sale and 1 SIP")).not.toBeInTheDocument());
});

test.each([
  ["MUTUAL_FUND", "100", "/funds/100?tab=history"],
  ["STOCK", "M&M.NS", "/stocks/M%26M.NS?tab=mine"],
])("editing a %s leads to its transactions", async (type, ref, address) => {
  go(<HoldingsTable />, holdings(type, ref));
  await openMenu();
  await choose("Edit transactions");
  expect(screen.getByRole("status")).toHaveTextContent(address);
});

test("another asset is deleted by holding", async () => {
  const sent = go(<HoldingsTable />, { ...holdings("INVESTMENT", "gold"), "DELETE /investments/gold": null });
  await openMenu();
  await hold(screen.getByRole("menuitem", { name: "Hold to delete" }));
  await waitFor(() => expect(sent.some((item) => item.call === "DELETE /investments/gold")).toBe(true));
});

test("what the family holds has no menu", async () => {
  go(<HoldingsTable holders />, holdings("STOCK", "ACME.NS"));
  expect(await screen.findByRole("link", { name: "Alpha" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Actions for/ })).not.toBeInTheDocument();
});

test("a stopped SIP can still be deleted, and not edited", async () => {
  const page = sipsOutline.make({ total: 1, bought: 0 });
  const sip = { ...page.items[0], id: "s1", name: "Alpha", status: "STOPPED", posted_count: 3 };
  const sent = go(<SipList />, {
    "GET /sips": { ...page, any_bought: false, items: [sip] },
    "GET /sips/s1": sip,
    "DELETE /sips/s1": null,
  });
  await openMenu();
  expect(screen.queryByRole("menuitem", { name: "Edit" })).not.toBeInTheDocument();
  await choose("Delete");
  await userEvent.click(await screen.findByLabelText("Keep them in my portfolio"));
  await hold(screen.getByRole("button", { name: "Hold to delete SIP", hidden: true }));
  await waitFor(() => expect(sent.find((item) => item.call === "DELETE /sips/s1")?.url).toContain("with_transactions=false"));
});

test("an account in use says why it stays", async () => {
  const refused = new Response(JSON.stringify({ detail: "Alpha is in use, so close it instead. Its history stays." }), { status: 409 });
  go(<AccountCards accounts={[{ ...ACCOUNT, id: "1", name: "Alpha" }]} />, { "GET /accounts": [], "DELETE /accounts/1": () => refused });
  await openMenu();
  await hold(screen.getByRole("menuitem", { name: "Hold to delete" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("close it instead");
});

function Line({ line }: { line: Partial<StatementLine> }) {
  return useStatementActions().actions({ label: "Alpha", on: "2026-01-05", entry: null, ...line } as StatementLine);
}

test("a purchase in a statement is changed on the transactions page, and deleted from here", async () => {
  const sent = go(<Line line={{ source: "STOCK", ref: "A.NS", trade: { id: "t7", kind: "stocks", on: "2026-01-05" } }} />, {
    "DELETE /stocks/transactions/t7": null,
  });
  await openMenu();
  await hold(screen.getByRole("menuitem", { name: "Hold to delete" }));
  await waitFor(() => expect(sent.some((item) => item.call === "DELETE /stocks/transactions/t7")).toBe(true));
  await openMenu();
  await choose("Edit in Transactions");
  expect(screen.getByRole("status")).toHaveTextContent("/transactions?kind=stocks&on=2026-01-05&show=t7");
});

test("a dividend in a statement only leads to its investment", async () => {
  go(<Line line={{ source: "STOCK", ref: "A.NS" }} />, {});
  await openMenu();
  expect(screen.getAllByRole("menuitem")).toHaveLength(1);
  await choose("Open investment");
  expect(screen.getByRole("status")).toHaveTextContent("/stocks/A.NS");
});
