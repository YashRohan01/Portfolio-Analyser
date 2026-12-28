import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { fakeApi, show } from "../test/render";
import { FamilyPrivacy, PrivacyBefore } from "./FamilyPrivacy";

afterEach(() => vi.unstubAllGlobals());

const holding = (name: string, more: object = {}) => ({
  asset_type: "MUTUAL_FUND",
  ref: "100",
  name,
  category: "Flexi Cap Fund",
  issuer: null,
  is_open: true,
  value: "3000",
  level: "SHOWN",
  shown: "3000",
  hidden: "0",
  left_out: "0",
  kept_transactions: 0,
  by_transaction: true,
  ...more,
});
const ALPHA = holding("Alpha Fund", { kept_transactions: 2, shown: "1200" });
const ACME = holding("Acme", { asset_type: "STOCK", ref: "ACME.NS", level: "HIDDEN" });
const DEPOSIT = holding("HDFC deposit", { asset_type: "INVESTMENT", ref: "dep", level: "LEFT_OUT", by_transaction: false });
const page = (items: object[], held = items.length) => ({ total: items.length, held, shown: "3000", hidden: "500", left_out: "70", items });
const bought = (id: string, on: string) => ({
  id,
  what: "BUY",
  on,
  amount: "1000",
  units: "50",
  label: null,
  is_sip: true,
  monthly: false,
  level: "SHOWN",
});
const api = (more: Record<string, unknown> = {}) =>
  fakeApi({ "GET /family/privacy": page([ALPHA, ACME, DEPOSIT]), "PUT /family/privacy": null, ...more });
const puts = (sent: ReturnType<typeof fakeApi>) => sent.filter(({ call }) => call === "PUT /family/privacy").map(({ body }) => body);

test("it says how much the family sees, and what of each investment", async () => {
  api();
  show(<FamilyPrivacy />);
  const alpha = await screen.findByRole("combobox", { name: "What your family sees of Alpha Fund" });
  expect(alpha).toHaveTextContent("Shown");
  expect(screen.getByRole("combobox", { name: "What your family sees of Acme" })).toHaveTextContent("Hidden");
  expect(screen.getByRole("combobox", { name: "What your family sees of HDFC deposit" })).toHaveTextContent("Left out");
  expect(screen.getByText("₹1,200 shown")).toBeInTheDocument(); // some of its transactions are kept back
  expect(screen.getByText("₹500")).toBeInTheDocument();
  expect(screen.getByText("₹70")).toBeInTheDocument();
});

test("an investment can be hidden with or without its amount", async () => {
  const sent = api();
  show(<FamilyPrivacy />);
  await userEvent.click(await screen.findByRole("combobox", { name: "What your family sees of Alpha Fund" }));
  expect(screen.getByRole("option", { name: /The amount counts, without a name/ })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("option", { name: /Neither the name nor the amount/ }));
  await waitFor(() => expect(puts(sent)).toEqual([{ level: "LEFT_OUT", scheme_codes: [100] }]));
});

test("several investments of different kinds change together", async () => {
  const sent = api();
  show(<FamilyPrivacy />);
  const hide = await screen.findByRole("button", { name: "Hide" });
  expect(hide).toBeDisabled();
  expect(hide).toHaveAttribute("title", "Tick some investments first");
  await userEvent.click(screen.getByRole("checkbox", { name: "Select all shown" }));
  expect(screen.getByText("3 selected")).toBeInTheDocument();
  await userEvent.click(hide);
  await waitFor(() =>
    expect(puts(sent)).toEqual([{ level: "HIDDEN", scheme_codes: [100], symbols: ["ACME.NS"], investment_ids: ["dep"] }]),
  );
  expect(await screen.findByText("Tick investments to change them together")).toBeInTheDocument();
});

test("single transactions have a choice of their own, except in a deposit", async () => {
  const sent = api({
    "GET /family/privacy/transactions": { total: 2, level: "SHOWN", items: [bought("t2", "2024-01-31"), bought("t1", "2023-12-29")] },
  });
  show(<FamilyPrivacy />);
  expect(await screen.findByRole("button", { name: "Transactions of Alpha Fund" })).toHaveTextContent("2 set apart");
  expect(screen.queryByRole("button", { name: "Transactions of HDFC deposit" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Transactions of Alpha Fund" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Alpha Fund" }));
  await userEvent.click(await dialog.findByRole("combobox", { name: "What your family sees of SIP purchase on 31 Jan 2024" }));
  await userEvent.click(dialog.getByRole("option", { name: /^Hidden/ }));
  await waitFor(() => expect(puts(sent)).toEqual([{ level: "HIDDEN", transaction_ids: ["t2"] }]));
  await userEvent.click(dialog.getByRole("checkbox", { name: "Select all shown" }));
  await waitFor(() => expect(dialog.getByRole("button", { name: "Leave out" })).toBeEnabled());
  await userEvent.click(dialog.getByRole("button", { name: "Leave out" }));
  await waitFor(() => expect(puts(sent)[1]).toEqual({ level: "LEFT_OUT", transaction_ids: ["t2", "t1"] }));
});

test("transactions of a hidden stock say that the stricter choice counts", async () => {
  const sent = api({ "GET /family/privacy/transactions": { total: 1, level: "HIDDEN", items: [bought("s1", "2024-01-31")] } });
  show(<FamilyPrivacy />);
  await userEvent.click(await screen.findByRole("button", { name: "Transactions of Acme" }));
  expect(await screen.findByText(/The whole investment is hidden, and the stricter choice counts/)).toBeInTheDocument();
  expect(sent.at(-1)?.url).toContain("asset_type=STOCK&ref=ACME.NS");
});

test("a filter that finds nothing can be cleared", async () => {
  const sent = api({ "GET /family/privacy": (_: unknown, url: URL) => (url.searchParams.get("level") ? page([], 3) : page([ALPHA])) });
  show(<FamilyPrivacy />);
  await userEvent.click(await screen.findByRole("combobox", { name: "Which ones" }));
  await userEvent.click(screen.getByRole("option", { name: "Left out" }));
  await userEvent.click(await screen.findByRole("button", { name: "Clear the filter" }));
  expect(await screen.findByText("Alpha Fund")).toBeInTheDocument();
  expect(sent.some(({ url }) => url.includes("level=LEFT_OUT"))).toBe(true);
});

test("without a family it is offered to those who have something to hide", async () => {
  api();
  show(<PrivacyBefore />);
  await userEvent.click(await screen.findByRole("button", { name: "Choose what to hide" }));
  expect(await screen.findByRole("combobox", { name: "What your family sees of Alpha Fund" })).toBeInTheDocument();
});
