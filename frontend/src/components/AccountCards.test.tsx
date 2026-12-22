import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Entry } from "../api/entries";
import { ACCOUNT } from "../test/accounts";
import { fakeApi, show } from "../test/render";
import { ColorStep } from "./ColorStep";
import { MoneyTable } from "./MoneyTable";
import { SpendingGlance } from "./SpendingGlance";

afterEach(() => vi.unstubAllGlobals());

const KOTAK = { ...ACCOUNT, name: "Kotak", color: "#E5484D" };
const ZEN = { ...ACCOUNT, id: 2, type: "CREDIT_CARD" as const, name: "Kotak Zen", color: "#F5D90A", balance: "-2500" };
const OLD = { ...ACCOUNT, id: 3, name: "Old", closed_on: "2024-01-01" };

const spending = (total: string) => ({
  total,
  by_category: [{ ref: 1, name: "Groceries", amount: total, share: 1, previous: "0" }],
});

test("the dashboard shows what was spent from the accounts that are ticked", async () => {
  const sent = fakeApi({
    "GET /accounts": [KOTAK, ZEN, OLD],
    "GET /entries/spending": (_: unknown, url: URL) => spending(String(100 * (3 - url.searchParams.getAll("account_id").length))),
  });
  show(<SpendingGlance />);
  expect(await screen.findByText(/from all accounts/)).toBeInTheDocument();
  expect((await screen.findAllByText("₹300")).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: /^Old/ })).not.toBeInTheDocument();
  const zen = screen.getByRole("button", { name: /^Kotak Zen/ });
  await userEvent.click(zen);
  expect(zen).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText(/from Kotak Zen$/)).toBeInTheDocument();
  expect((await screen.findAllByText("₹200")).length).toBeGreaterThan(0);
  expect(sent.at(-1)?.url).toMatch(/account_id=2$/);
  await userEvent.click(zen);
  expect(screen.getByText(/from all accounts/)).toBeInTheDocument();
});

test("without an account the dashboard says how to start", async () => {
  fakeApi({ "GET /accounts": [] });
  show(<SpendingGlance />);
  expect(await screen.findByRole("link", { name: "Add an account" })).toHaveAttribute("href", "/accounts");
});

test("a colour of one's own is used once it is complete", async () => {
  const onChange = vi.fn();
  show(<ColorStep color="#E5484D" onChange={onChange} preview={KOTAK} />);
  expect(screen.getByRole("button", { name: "Red" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.type(screen.getByLabelText("Your own colour, optional"), "#2dd4b");
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText("Your own colour, optional"), "f");
  expect(onChange).toHaveBeenCalledExactlyOnceWith("#2DD4BF");
});

test("a payee without a category is asked about in the list, and the answer is remembered", async () => {
  const category = (id: number, name: string, kind = "EXPENSE") => ({ id, key: name, kind, name, is_hidden: false });
  const sent = fakeApi({
    "GET /accounts": [KOTAK],
    "GET /categories": [category(1, "Groceries"), category(2, "Salary", "INCOME")],
    "PUT /entries/7": {},
  });
  const entry = {
    id: 7,
    kind: "EXPENSE",
    account_id: 1,
    account_name: "Kotak",
    to_account_id: null,
    entry_date: "2024-03-02",
    amount: "450",
    payee: "Raju",
    category_id: null,
    category_name: null,
    note: null,
  } as unknown as Entry;
  show(<MoneyTable items={[entry]} />);
  const answer = await screen.findByRole("button", { name: "Groceries" });
  expect(screen.queryByRole("button", { name: "Salary" })).not.toBeInTheDocument();
  await userEvent.click(answer);
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /entries/7")?.body).toMatchObject({ category_id: 1, remember: "ALWAYS", payee: "Raju" }),
  );
});
