import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Asset, AssetKind } from "../api/assets";
import { ACCOUNT } from "../test/accounts";
import { fakeApi, show } from "../test/render";
import { AssetForm } from "./AssetForm";
import { usualAccount } from "./AccountField";
import { ClosingForm } from "./ClosingForm";
import { EntryForm } from "./EntryForm";
import { StockForm } from "./StockForm";
import { TransactionForm } from "./TransactionForm";

afterEach(() => vi.unstubAllGlobals());

const CARD = { ...ACCOUNT, id: 2, type: "CREDIT_CARD" as const, name: "Regalia", balance: "-500" };
const ICICI = { ...ACCOUNT, id: 3, name: "ICICI", last_used: false };
const OLD = { ...ICICI, id: 4, name: "Old bank", closed_on: "2024-02-01" };
const FUND = { scheme_code: 100, scheme_name: "Alpha Fund" } as never;
const EPF = {
  key: "EPF",
  name: "EPF",
  group: "Retirement",
  method: "ACCOUNT",
  about: "",
  unit: null,
  entry_kinds: ["DEPOSIT", "WITHDRAW", "VALUE", "RATE"],
  labels: ["Your share", "Employer's share"],
  fields: [],
  rates: [],
  retired: false,
} as AssetKind;
const asset = (more: Partial<Asset>) => ({ id: 7, name: "My asset", maturity_date: null, account_id: null, ...more }) as Asset;
const names = (box: HTMLElement) =>
  within(box)
    .getAllByRole("option")
    .map((option) => option.textContent);

test("a card or a closed account is never the first choice", () => {
  expect(usualAccount([{ ...CARD, last_used: true }, OLD, ICICI])).toBe(3);
  expect(usualAccount([ICICI, ACCOUNT])).toBe(1);
  expect(usualAccount([CARD])).toBeNull();
});

test("a purchase starts on the account used last and is saved with it", async () => {
  const sent = fakeApi({
    "GET /accounts": [ICICI, ACCOUNT, OLD],
    "GET /transactions/nav": { nav: "25", nav_date: "2024-03-04" },
    "POST /transactions": { id: 1 },
  });
  show(<TransactionForm fund={FUND} onClose={vi.fn()} />);
  expect(await screen.findByRole("option", { name: "HDFC, ₹1,25,000" })).toBeInTheDocument();
  expect(screen.getByLabelText("Paid from")).toHaveValue("1");
  expect(names(screen.getByLabelText("Paid from"))).toEqual(["ICICI, ₹1,25,000", "HDFC, ₹1,25,000", "No account"]);
  await userEvent.selectOptions(screen.getByLabelText("Paid from"), "3");
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2023-12-31" } });
  expect(screen.getByText("ICICI starts on 1 Jan 2024, so this doesn't change its balance")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2024-03-04" } });
  expect(screen.queryByText(/so this doesn't change/)).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "1000");
  await userEvent.click(screen.getByRole("button", { name: "Save transaction" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /transactions")?.body.account_id).toBe(3));
});

test("an account is optional, with a warning about the figures", async () => {
  const sent = fakeApi({
    "GET /accounts": [ACCOUNT],
    "GET /transactions/nav": { nav: "25", nav_date: "2024-03-04" },
    "POST /transactions": { id: 1 },
  });
  show(<TransactionForm fund={FUND} onClose={vi.fn()} />);
  await screen.findByRole("option", { name: /HDFC/ });
  expect(screen.queryByText(/less accurate/)).not.toBeInTheDocument();
  await userEvent.selectOptions(screen.getByLabelText("Paid from"), "No account");
  expect(screen.getByLabelText("Paid from")).toHaveAccessibleDescription(/total wealth and financial health will be less accurate/);
  fireEvent.change(screen.getByLabelText("Date"), { target: { value: "2024-03-04" } });
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "1000");
  await userEvent.click(screen.getByRole("button", { name: "Save transaction" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /transactions")?.body.account_id).toBeNull());
});

test("the money of a sale is paid into an account", async () => {
  fakeApi({ "GET /accounts": [ACCOUNT] });
  show(<StockForm onClose={vi.fn()} />);
  expect(await screen.findByLabelText("Paid from")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  expect(screen.getByLabelText("Paid into")).toBeInTheDocument();
});

test("what was saved without an account stays without one, and a closed account stays chosen", async () => {
  fakeApi({ "GET /accounts": [ACCOUNT, OLD], "GET /investments/types": [{ ...EPF, key: "FD", labels: [] }] });
  const { unmount } = show(<AssetForm existing={asset({ type: "FD", values: {} })} onClose={vi.fn()} />);
  expect(await screen.findByRole("option", { name: "No account" })).toBeInTheDocument();
  expect(screen.getByLabelText("Paid from")).toHaveValue("");
  unmount();
  show(<AssetForm existing={asset({ type: "FD", values: {}, account_id: 4 })} onClose={vi.fn()} />);
  await screen.findByRole("option", { name: /Old bank/ });
  expect(screen.getByLabelText("Paid from")).toHaveValue("4");
});

test("without any account the form still works and says how to add one", async () => {
  fakeApi({ "GET /accounts": [] });
  show(<TransactionForm fund={FUND} onClose={vi.fn()} />);
  expect(await screen.findByRole("link", { name: "Add a bank account" })).toHaveAttribute("href", "/accounts");
  expect(screen.queryByLabelText("Paid from")).not.toBeInTheDocument();
});

test("a provident fund is taken from the salary unless an account is chosen", async () => {
  const sent = fakeApi({ "GET /accounts": [ACCOUNT], "GET /investments/types": [EPF], "POST /investments": { id: 1 } });
  show(<AssetForm onClose={vi.fn()} />);
  await userEvent.click(await screen.findByRole("button", { name: /EPF/ }));
  await screen.findByRole("option", { name: /HDFC/ });
  expect(screen.getByLabelText("Your share is paid from")).toHaveDisplayValue("Taken from my salary before I get it");
  await userEvent.click(screen.getByRole("button", { name: "Save asset" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /investments")?.body.account_id).toBeNull());
});

test("only entries that move the user's own money ask for an account", async () => {
  const sent = fakeApi({ "GET /accounts": [ACCOUNT, ICICI], "POST /investments/7/entries": null });
  show(<EntryForm asset={asset({ account_id: 3 })} kind={EPF} onClose={vi.fn()} />);
  await screen.findByRole("option", { name: /ICICI/ });
  expect(screen.getByLabelText("Paid from")).toHaveValue("3");
  await userEvent.selectOptions(screen.getByLabelText("Whose share?"), "Employer's share");
  expect(screen.queryByLabelText("Paid from")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "New rate" }));
  expect(screen.queryByLabelText(/^Paid/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Money out" }));
  await userEvent.selectOptions(screen.getByLabelText("Paid into"), "1");
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "500");
  await userEvent.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /investments/7/entries")?.body).toMatchObject({ kind: "WITHDRAW", account_id: 1 }),
  );
});

test("a closed deposit pays into the account it came from unless another is chosen", async () => {
  const sent = fakeApi({ "GET /accounts": [ACCOUNT, ICICI], "PUT /investments/7/closing": null });
  show(<ClosingForm asset={asset({ account_id: 3 })} onClose={vi.fn()} />);
  await screen.findByRole("option", { name: /ICICI/ });
  expect(screen.getByLabelText("Paid into")).toHaveValue("3");
  await userEvent.type(screen.getByLabelText("Money received (₹)"), "900");
  await userEvent.click(screen.getByRole("button", { name: "Close asset" }));
  await waitFor(() => expect(sent.at(-1)?.body ?? sent.find((item) => item.body)?.body).toMatchObject({ account_id: 3, amount: "900" }));
});

test("retired types are not offered", async () => {
  fakeApi({ "GET /accounts": [], "GET /investments/types": [EPF, { ...EPF, key: "SAVINGS_ACCOUNT", name: "Savings account", retired: true }] });
  show(<AssetForm onClose={vi.fn()} />);
  expect(await screen.findByRole("button", { name: /EPF/ })).toBeInTheDocument();
  expect(screen.queryByText("Savings account")).not.toBeInTheDocument();
});
