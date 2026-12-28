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
  level_for_all: "SHOWN",
  differs: [],
  ...more,
});
const ALPHA = holding("Alpha Fund", { kept_transactions: 2, shown: "1200" });
const ACME = holding("Acme", { asset_type: "STOCK", ref: "ACME.NS", level: "HIDDEN" });
const DEPOSIT = holding("HDFC deposit", { asset_type: "INVESTMENT", ref: "dep", level: "LEFT_OUT", by_transaction: false });
const KINDS = [
  { key: "MUTUAL_FUND", name: "Mutual funds" },
  { key: "STOCK", name: "Stocks and ETFs" },
  { key: "BANK_FD", name: "Fixed deposits" },
];
const person = (id: string, name: string, username: string | null = null) =>
  ({ id, name, username, role: "MEMBER", joined_on: "2024-01-31", is_you: false }) as const;
const FAMILY = [person("r", "Ravi", "ravi"), person("m", "Meera")];
const page = (items: object[], held = items.length) => ({ total: items.length, held, kinds: KINDS, shown: "3000", hidden: "500", left_out: "70", items });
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
  level_for_all: "SHOWN",
  differs: [],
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

test("the kinds of investments are modules at the top of the form", async () => {
  const ofKind: Record<string, object> = { STOCK: ACME, BANK_FD: DEPOSIT };
  const sent = api({
    "GET /family/privacy": (_: unknown, url: URL) => {
      const one = ofKind[url.searchParams.get("kind") ?? ""];
      return page(one ? [one] : [ALPHA, ACME, DEPOSIT]);
    },
  });
  show(<FamilyPrivacy />);
  const kinds = within(await screen.findByRole("tablist", { name: "Kinds of investments" }));
  expect(kinds.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["All", "Mutual funds", "Stocks and ETFs", "Fixed deposits"]);
  await userEvent.click(await screen.findByRole("checkbox", { name: "Select Alpha Fund" }));
  await userEvent.click(kinds.getByRole("tab", { name: "Fixed deposits" }));
  await waitFor(() => expect(screen.queryByText("Alpha Fund")).not.toBeInTheDocument());
  expect(screen.getByText("HDFC deposit")).toBeInTheDocument();
  expect(kinds.getByRole("tab", { name: "Fixed deposits" })).toHaveAttribute("aria-selected", "true");
  expect(sent.at(-1)?.url).toContain("kind=BANK_FD");
  await userEvent.click(kinds.getByRole("tab", { name: "All" }));
  expect(await screen.findByRole("checkbox", { name: "Select Alpha Fund" })).not.toBeChecked();
});

test("with one kind there is nothing to switch", async () => {
  api({ "GET /family/privacy": { ...page([ALPHA]), kinds: KINDS.slice(0, 1) } });
  show(<FamilyPrivacy />);
  await screen.findByRole("combobox", { name: "What your family sees of Alpha Fund" });
  expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "Choose for" })).not.toBeInTheDocument(); // nobody else is there
});

test("each person can have a choice of their own", async () => {
  const forRavi = page([{ ...ALPHA, level: "HIDDEN" }]);
  const sent = api({
    "GET /family/privacy": (_: unknown, url: URL) => (url.searchParams.get("member") === "r" ? forRavi : page([ALPHA])),
    "GET /family/privacy/transactions": { total: 1, level: "SHOWN", items: [bought("t1", "2024-01-31")] },
  });
  show(<FamilyPrivacy others={FAMILY} />);
  await userEvent.click(await screen.findByRole("combobox", { name: "Choose for" }));
  expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
    "EverybodyAlso people who join later",
    "Ravi@ravi",
    "Meera",
  ]);
  await userEvent.click(screen.getByRole("option", { name: /Ravi/ }));
  const alpha = await screen.findByRole("combobox", { name: "What Ravi sees of Alpha Fund" });
  expect(alpha).toHaveTextContent("Hidden");
  expect(screen.getByText("Everybody: Shown")).toBeInTheDocument();
  await userEvent.click(alpha);
  await userEvent.click(screen.getByRole("option", { name: /^Shown.*The same as everybody/ }));
  await waitFor(() => expect(puts(sent)).toEqual([{ level: "SHOWN", member_id: "r", scheme_codes: [100] }]));

  await userEvent.click(screen.getByRole("button", { name: "Transactions of Alpha Fund" }));
  const dialog = within(await screen.findByRole("dialog", { name: "Alpha Fund" }));
  await userEvent.click(await dialog.findByRole("combobox", { name: "What Ravi sees of SIP purchase on 31 Jan 2024" }));
  await userEvent.click(dialog.getByRole("option", { name: /^Left out/ }));
  await waitFor(() => expect(puts(sent)[1]).toEqual({ level: "LEFT_OUT", member_id: "r", transaction_ids: ["t1"] }));
  expect(sent.find(({ call }) => call === "GET /family/privacy/transactions")?.url).toContain("member=r");
});

test("what everybody sees says for whom it differs", async () => {
  const differs = [
    { member_id: "r", level: "LEFT_OUT" },
    { member_id: "m", level: "SHOWN" },
  ];
  api({ "GET /family/privacy": page([{ ...ALPHA, differs }]) });
  show(<FamilyPrivacy others={FAMILY} />);
  expect(await screen.findByText("Ravi: Left out")).toBeInTheDocument();
  expect(screen.getByText("Meera: other transactions")).toBeInTheDocument();
});
