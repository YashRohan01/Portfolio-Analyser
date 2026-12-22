import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Asset, AssetField, AssetKind } from "../api/assets";
import { fakeApi, show } from "../test/render";
import { AssetForm, officialRate } from "./AssetForm";
import { ClosingForm } from "./ClosingForm";
import { EntryForm } from "./EntryForm";

const field = (name: string, label: string, kind: AssetField["kind"], more: Partial<AssetField> = {}): AssetField => ({
  name,
  label,
  kind,
  required: false,
  hint: null,
  options: [],
  default: null,
  opening: false,
  ...more,
});
const kind = (more: Partial<AssetKind>): AssetKind => ({
  key: "NSC",
  name: "National Savings Certificate",
  group: "Post office",
  method: "DEPOSIT",
  about: "Five years",
  unit: null,
  entry_kinds: [],
  labels: [],
  retired: false,
  fields: [
    field("amount", "Amount deposited (₹)", "money", { required: true }),
    field("start_date", "Bought on", "past_date", { required: true }),
    field("rate", "Interest rate", "percent", { required: true }),
    field("notes", "Notes", "text"),
  ],
  rates: [
    { since: "2020-04-01", rate: "6.800000" },
    { since: "2023-04-01", rate: "7.700000" },
  ],
  ...more,
});
const GOLD = kind({
  key: "GOLD_COIN",
  name: "Gold coin or bar",
  group: "Metals",
  method: "UNITS",
  about: "Physical gold",
  unit: "gram",
  entry_kinds: ["BUY", "SELL", "VALUE", "INCOME"],
});
const EPF = kind({
  key: "EPF",
  method: "ACCOUNT",
  entry_kinds: ["DEPOSIT", "WITHDRAW", "VALUE", "RATE"],
  labels: ["Your share", "Employer's share"],
});
const ASSET = { id: 7, name: "My asset", maturity_date: null, maturity_value: null, account_id: null } as Asset;

afterEach(() => vi.unstubAllGlobals());

test("knows the official rate of a day", () => {
  expect(officialRate(kind({}), "2023-03-31")).toBe("6.8");
  expect(officialRate(kind({}), "2023-04-01")).toBe("7.7");
  expect(officialRate(kind({}), "2010-01-01")).toBeNull();
});

test("narrows the types, fills in the official rate and saves the answers", async () => {
  const sent = fakeApi({ "GET /investments/types": [kind({}), GOLD], "POST /investments": { id: 1 } });
  const closed = vi.fn();
  show(<AssetForm onClose={closed} />);
  await userEvent.type(await screen.findByLabelText("What do you own?"), "savings");
  await waitFor(() => expect(screen.queryByText("Gold coin or bar")).not.toBeInTheDocument());
  await userEvent.click(screen.getByRole("button", { name: /National Savings/ }));

  await userEvent.type(screen.getByLabelText("Amount deposited (₹)"), "10000");
  fireEvent.change(screen.getByLabelText("Bought on"), { target: { value: "2022-06-01" } });
  expect(screen.getByLabelText("Interest rate")).toHaveValue(6.8);
  fireEvent.change(screen.getByLabelText("Bought on"), { target: { value: "2023-06-01" } });
  expect(screen.getByLabelText("Interest rate")).toHaveValue(7.7);
  await userEvent.click(screen.getByRole("button", { name: "Save asset" }));

  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(sent.find((item) => item.call === "POST /investments")?.body).toEqual({
    type: "NSC",
    values: { amount: "10000", start_date: "2023-06-01", rate: "7.7", notes: null },
    account_id: null,
  });
});

test("never replaces a rate that was typed", async () => {
  fakeApi({ "GET /investments/types": [kind({})] });
  show(<AssetForm onClose={vi.fn()} />);
  await userEvent.click(await screen.findByRole("button", { name: /National Savings/ }));
  await userEvent.type(screen.getByLabelText("Interest rate"), "9");
  fireEvent.change(screen.getByLabelText("Bought on"), { target: { value: "2023-06-01" } });
  expect(screen.getByLabelText("Interest rate")).toHaveValue(9);
});

const posted = (sent: ReturnType<typeof fakeApi>) => sent.filter((item) => item.call.startsWith("POST")).map((item) => item.body);

test("a sale of gold sends quantity, price and charges", async () => {
  const sent = fakeApi({ "POST /investments/7/entries": null });
  show(<EntryForm asset={ASSET} kind={GOLD} onClose={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Sold" }));
  await userEvent.type(screen.getByLabelText("Quantity (grams)"), "2");
  await userEvent.type(screen.getByLabelText("Price per gram (₹)"), "6000");
  await userEvent.type(screen.getByLabelText("Charges (₹), optional"), "100");
  expect(screen.getByText("₹11,900.00")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(posted(sent)).toHaveLength(1));
  expect(posted(sent)[0]).toMatchObject({ kind: "SELL", quantity: "2", price: "6000", charges: "100", amount: null, monthly: false });
});

test("a monthly contribution keeps its share, and a new rate drops both", async () => {
  const sent = fakeApi({ "POST /investments/7/entries": null });
  show(<EntryForm asset={ASSET} kind={EPF} onClose={vi.fn()} />);
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "1800");
  await userEvent.selectOptions(screen.getByLabelText("Whose share?"), "Employer's share");
  await userEvent.click(screen.getByLabelText("Repeat every month"));
  await userEvent.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(posted(sent)).toHaveLength(1));
  expect(posted(sent)[0]).toMatchObject({ kind: "DEPOSIT", amount: "1800", label: "Employer's share", monthly: true, until: null });

  await userEvent.click(screen.getByRole("button", { name: "New rate" }));
  await userEvent.type(screen.getByLabelText("Interest rate (% a year)"), "8");
  await userEvent.click(screen.getByRole("button", { name: "Save entry" }));
  await waitFor(() => expect(posted(sent)).toHaveLength(2));
  expect(posted(sent)[1]).toMatchObject({ kind: "RATE", rate: "8", amount: null, label: null, monthly: false });
});

test("closing something that matured suggests the maturity date and amount", () => {
  show(<ClosingForm asset={{ ...ASSET, maturity_date: "2023-06-01", maturity_value: "107185.90" }} onClose={vi.fn()} />);
  expect(screen.getByLabelText("Closed on")).toHaveValue("2023-06-01");
  expect(screen.getByLabelText("Money received (₹)")).toHaveValue(107185.9);
});
