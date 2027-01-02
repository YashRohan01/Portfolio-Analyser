import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Duplicate, StatementGroup, StatementImport, StatementLook } from "../api/statements";
import { DownloadStatement } from "../components/DownloadStatement";
import { ImportStatement } from "../components/ImportStatement";
import { StatementQuestion } from "../components/StatementQuestion";
import { forgetPlaces } from "../lib/place";
import { ACCOUNT } from "../test/accounts";
import { choose } from "../test/choose";
import { fakeApi, show } from "../test/render";
import { StatementPage } from "./StatementPage";
import { StatementsPage } from "./StatementsPage";

const CARD = { ...ACCOUNT, id: "2", name: "Visa", type: "CREDIT_CARD" as const, balance: "-8000.00", last_used: false };
const CATEGORIES = [
  { id: "10", parent_id: null, key: "FOOD", name: "Food", is_hidden: false },
  { id: "11", parent_id: "10", key: "EATING_OUT", name: "Eating out", is_hidden: false },
  { id: "20", parent_id: null, key: "SALARY", name: "Salary", is_hidden: false },
];
const STATEMENT: StatementImport = {
  id: "5",
  account_id: "1",
  account_name: "HDFC",
  file_name: "january.pdf",
  status: "REVIEW",
  since: "2024-01-01",
  until: "2024-01-31",
  created_at: "2024-02-01T10:00:00Z",
  lines: 6,
  unread: 0,
  breaks: 0,
  has_balance: true,
  closing_balance: "9000.00",
  names_account: true,
  money_in: "5000.00",
  money_out: "2450.00",
  asks: 2,
  counts: { ASK: 3, SORTED: 2, KNOWN: 1, IMPORTED: 0, LEFT_OUT: 0 },
  duplicates: 1,
  can_start_here: false,
  starts_here: false,
  account_starts: "2024-01-01",
  off_by: null,
};
const GROUP: StatementGroup = {
  key: "rahul sharma",
  payee: "Rahul Sharma",
  is_in: false,
  count: 2,
  total: "900.00",
  since: "2024-01-03",
  until: "2024-01-20",
  kind: "EXPENSE",
  category_id: null,
  category_name: null,
  subcategory_name: null,
  is_mixed: false,
  other_account_id: null,
  note: null,
  notes_differ: false,
  reason: "UNKNOWN",
  same_as: null,
  sample: "UPI-RAHUL SHARMA-RAHUL@OKAXIS-4001",
};
const OTHER = { ...GROUP, key: "meera", payee: "Meera", count: 1, total: "100.00" };
const LINES = {
  total: 2,
  items: [
    { ...GROUP, id: "71", line_date: "2024-01-03", description: "UPI-1", amount: "-500.00", is_left_out: false },
    { ...GROUP, id: "72", line_date: "2024-01-20", description: "UPI-2", amount: "-400.00", is_left_out: false },
  ],
};
const PRINTED = {
  total: 3,
  items: [
    { ...LINES.items[0], part: "ASK", balance: "8500.00", group: GROUP },
    {
      ...LINES.items[1],
      id: "80",
      payee: "Swiggy",
      line_date: "2024-01-05",
      category_name: "Food",
      subcategory_name: "Eating out",
      part: "SORTED",
      balance: "8300.00",
      group: { ...GROUP, key: "swiggy" },
    },
    {
      ...LINES.items[1],
      id: "81",
      payee: "Infosys",
      line_date: "2024-01-20",
      amount: "5000.00",
      part: "KNOWN",
      same_as: "Salary",
      balance: "13300.00",
      group: { ...GROUP, key: "infosys", is_in: true },
    },
  ],
};
const BASE = {
  "GET /statements/5/all": PRINTED,
  "GET /accounts": [ACCOUNT, CARD],
  "GET /categories": CATEGORIES,
  "GET /statements/5/lines": LINES,
  "PATCH /statements/5/lines": { changed: 2 },
};
const locked = (detail: string) => new Response(JSON.stringify({ detail }), { status: 423 });

const page = (statement: Partial<StatementImport> = {}, groups: StatementGroup[] = [GROUP, OTHER], more = {}) => {
  const sent = fakeApi({
    ...BASE,
    "GET /statements/5": { ...STATEMENT, ...statement },
    "GET /statements/5/groups": { total: groups.length, items: groups },
    ...more,
  });
  window.history.pushState({}, "", "/");
  show(
    <Routes>
      <Route path="/" element={<Open />} />
    </Routes>,
  );
  return sent;
};
/** The page reads its number from the address. */
function Open() {
  return (
    <Routes location="/statements/5">
      <Route path="/statements/:id" element={<StatementPage />} />
    </Routes>
  );
}

beforeEach(forgetPlaces);
afterEach(() => vi.unstubAllGlobals());

const LOOK: StatementLook = {
  bank: "HDFC Bank",
  is_card: false,
  last4: "1234",
  since: "2024-01-01",
  until: "2024-01-31",
  lines: 6,
  account_id: "1",
  match: "NUMBER",
  possible: 1,
};
const LOOKED = { ...BASE, "POST /statements/look": LOOK };
const pdf = (name = "january.pdf") => new File([`%PDF ${name}`], name);
const giveFile = async (...files: File[]) => {
  await userEvent.click(screen.getByRole("button", { name: "Import statements" }));
  await userEvent.upload(await screen.findByLabelText<HTMLInputElement>("Statements"), files.length ? files : [pdf()]);
};
const confirm = async (name = "Confirm") => {
  await waitFor(() => expect(screen.getByRole("button", { name })).not.toHaveAttribute("aria-disabled", "true"));
  await userEvent.click(screen.getByRole("button", { name }));
};
const bodies = (sent: ReturnType<typeof fakeApi>, call: string) =>
  sent.filter((item) => item.call === call).map((item) => item.body as unknown);
/** Answers for one file after the other. */
const inTurn = (answers: unknown[]) => () => answers.shift();

test("a locked file asks for its password, and a wrong one can be corrected", async () => {
  const looks = [locked("It is protected."), locked("This password doesn't open the statement."), LOOK];
  const sent = fakeApi({ ...BASE, "POST /statements/look": inTurn(looks), "POST /statements": STATEMENT });
  show(<ImportStatement accountId="1" />);
  await giveFile();
  const box = await screen.findByLabelText("Password of the statement");
  expect(screen.queryByText("It is protected.")).not.toBeInTheDocument(); // the field says it already
  await userEvent.type(box, "guess{Enter}");
  expect(await screen.findByText("This password doesn't open the statement.")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Password of the statement"), "ed");
  expect(screen.queryByText("This password doesn't open the statement.")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Open statement" }));
  await confirm();
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(bodies(sent, "POST /statements/look")).toHaveLength(3); // one for each press, never more
});

test("without the password the statement stays closed, and Kosh says so", async () => {
  const sent = fakeApi({ ...BASE, "POST /statements/look": () => locked("It is protected.") });
  show(<ImportStatement accountId="1" />);
  await giveFile();
  await userEvent.click(await screen.findByRole("button", { name: "I don't have the password" }));
  expect(screen.getByText(/can't be opened without its password/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
  expect(bodies(sent, "POST /statements")).toEqual([]);
  await userEvent.click(screen.getByRole("button", { name: "Take january.pdf off the list" }));
  expect(screen.queryByText("january.pdf")).not.toBeInTheDocument();
});

test("the form says that a file is missing, and that several can be given", async () => {
  fakeApi(BASE);
  show(<ImportStatement accountId="1" />);
  await userEvent.click(screen.getByRole("button", { name: "Import statements" }));
  expect(await screen.findByText(/Add as many statements as you like, of one bank or several/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
  expect(screen.getByText("Choose a file from your computer.")).toBeInTheDocument();
});

test("each of several files is matched, and one press confirms them all", async () => {
  const card = { ...LOOK, is_card: true, bank: "ICICI Bank", last4: "9876", account_id: null, match: null, possible: 0 };
  const older = { ...LOOK, since: "2023-12-01", until: "2023-12-31", match: "BANK" as const };
  const sent = fakeApi({
    ...BASE,
    "POST /statements/look": inTurn([LOOK, card, { ...card, since: "2023-11-01" }, older]),
    "POST /accounts": { ...CARD, id: "9" },
    "POST /statements": STATEMENT,
  });
  show(<ImportStatement />);
  await giveFile(pdf("a.pdf"), pdf("b.pdf"), pdf("c.pdf"), pdf("d.pdf"));
  expect(await screen.findByText(/4 statements for 2 accounts/)).toBeInTheDocument();
  expect(screen.getByText("Matched by the number, which ends in 1234")).toBeInTheDocument();
  expect(screen.getByText("Matched by the bank. It is your only account at HDFC Bank")).toBeInTheDocument();
  expect(screen.getAllByText(/Not in Kosh yet/)).toHaveLength(2);
  await confirm("Confirm 4 statements");
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const made = { type: "CREDIT_CARD", name: "ICICI Bank card 9876", bank: "ICICI Bank", last4: "9876" };
  expect(bodies(sent, "POST /accounts")).toEqual([made]); // once, for both of its statements
  const calls = sent.map((item) => item.call);
  expect(calls.indexOf("POST /accounts")).toBeLessThan(calls.indexOf("POST /statements"));
  const read = bodies(sent, "POST /statements") as FormData[];
  expect(read.map((body) => [(body.get("file") as File).name, body.get("account_id")])).toEqual([
    ["c.pdf", "9"],
    ["d.pdf", "1"],
    ["a.pdf", "1"],
    ["b.pdf", "9"],
  ]);
});

test("a wrong match can be corrected, and one that isn't clear has to be chosen", async () => {
  const unclear = { ...LOOK, account_id: null, match: null, possible: 2 };
  const sent = fakeApi({ ...BASE, "POST /statements/look": inTurn([LOOK, unclear]), "POST /statements": STATEMENT });
  show(<ImportStatement />);
  await giveFile(pdf("a.pdf"), pdf("b.pdf"));
  expect(await screen.findByText("2 of your accounts fit. Choose the right one")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirm 2 statements" }));
  expect(bodies(sent, "POST /statements")).toEqual([]);
  await choose(screen.getByLabelText("Account for a.pdf"), "Visa");
  await choose(screen.getByLabelText("Account for b.pdf"), ACCOUNT.name);
  await confirm("Confirm 2 statements");
  await waitFor(() => expect(bodies(sent, "POST /statements")).toHaveLength(2));
  expect((bodies(sent, "POST /statements") as FormData[]).map((body) => body.get("account_id"))).toEqual(["2", "1"]);
});

test("a file that can't be read stays in the list, and the others go on", async () => {
  const broken = () => new Response(JSON.stringify({ detail: "This file is empty." }), { status: 422 });
  const sent = fakeApi({ ...BASE, "POST /statements/look": inTurn([LOOK, LOOK]), "POST /statements": inTurn([broken(), STATEMENT]) });
  show(<ImportStatement />);
  await giveFile(pdf("a.pdf"), pdf("b.pdf"));
  await confirm("Confirm 2 statements");
  expect(await screen.findByText("This file is empty.")).toBeInTheDocument();
  expect(screen.getByText("a.pdf")).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText("b.pdf")).not.toBeInTheDocument());
  expect(bodies(sent, "POST /statements")).toHaveLength(2);
});

test("all statements in review can be added together, the oldest first", async () => {
  const review = { ...STATEMENT, can_start_here: true };
  const sent = fakeApi({
    ...BASE,
    "GET /statements": { total: 2, items: [{ ...review, id: "6", since: "2024-02-01" }, review] },
    "GET /statements/5": review,
    "GET /statements/6": { ...STATEMENT, id: "6" },
    "POST /statements/5/save": STATEMENT,
    "POST /statements/6/save": STATEMENT,
  });
  show(<StatementsPage />);
  await userEvent.click(await screen.findByRole("button", { name: "Add all 2" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("2 possible duplicates aren't added");
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Add all 2" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const saved = sent.filter((item) => item.call.endsWith("/save"));
  expect(saved.map((item) => [item.call, item.body])).toEqual([
    ["POST /statements/5/save", { start_here: true }],
    ["POST /statements/6/save", { start_here: false }], // the account starts with the older one now
  ]);
});

test("the list starts with how it works", async () => {
  fakeApi({ ...BASE, "GET /statements": { total: 0, items: [] } });
  show(<StatementsPage />);
  expect(await screen.findByText("Your first statement brings its whole history with it")).toBeInTheDocument();
});

test("the list says which statements still need answers", async () => {
  fakeApi({
    ...BASE,
    "GET /statements": { total: 2, items: [STATEMENT, { ...STATEMENT, id: "6", status: "SAVED" }] },
  });
  show(<StatementsPage />);
  expect(await screen.findByText("2 payees to sort")).toBeInTheDocument();
  expect(screen.getByText("Added")).toBeInTheDocument();
});

test("answers go from one payee to the next", async () => {
  const sent = page();
  await userEvent.click(await screen.findByRole("button", { name: "Sort one by one" }));
  const dialog = await screen.findByRole("dialog", { name: "Rahul Sharma" });
  await choose(await within(dialog).findByLabelText("Category"), "Food");
  await choose(within(dialog).getByLabelText("Category"), "Eating out");
  await userEvent.click(within(dialog).getByRole("button", { name: "Save and next" }));
  expect(await screen.findByRole("dialog", { name: "Meera" })).toBeInTheDocument();
  expect(sent.find((item) => item.call.startsWith("PATCH"))?.body).toEqual({
    part: "ASK",
    key: "rahul sharma",
    is_in: false,
    kind: "EXPENSE",
    category_id: "11",
    other_account_id: null,
    remember: true,
  });
});

/** Answers the first question with Food, and leaves the request open until `finish` is called. */
const answerSlowly = async () => {
  let finish: (answer: unknown) => void = () => {};
  const sent = page({}, undefined, {
    "PATCH /statements/5/lines": () => new Promise((resolve) => (finish = resolve)),
  });
  await userEvent.click(await screen.findByRole("button", { name: "Sort one by one" }));
  await choose(await screen.findByLabelText("Category"), "Food");
  await userEvent.click(screen.getByRole("button", { name: "Save and next" }));
  await waitFor(() => expect(sent.some((item) => item.call.startsWith("PATCH"))).toBe(true));
  return { sent, finish: (answer: unknown) => finish(answer) };
};

test("the next payee doesn't wait until the answer is saved, but adding them all does", async () => {
  const { sent, finish } = await answerSlowly();
  const next = screen.getByRole("dialog", { name: "Meera" });
  await userEvent.click(within(next).getByRole("button", { name: "Close" }));
  await userEvent.click(screen.getByRole("button", { name: "Add 5 transactions" }));
  expect(await screen.findByText("Your last answers are still being saved")).toBeInTheDocument();
  const loads = (call = "GET /statements/5") => sent.filter((item) => item.call === call).length;
  const [before, accounts] = [loads(), loads("GET /accounts")];
  finish({ changed: 2 });
  await waitFor(() => expect(screen.queryByText("Your last answers are still being saved")).not.toBeInTheDocument());
  await waitFor(() => expect(loads()).toBe(before + 1));
  expect(loads("GET /accounts")).toBe(accounts); // nothing about them changed
});

test("an answer that couldn't be saved comes back after the open question, filled in", async () => {
  const { finish } = await answerSlowly();
  finish(new Response(JSON.stringify({ detail: "The server is busy" }), { status: 503 }));
  const next = screen.getByRole("dialog", { name: "Meera" });
  await userEvent.click(await within(next).findByRole("button", { name: /^Skip/ }));
  const again = await screen.findByRole("dialog", { name: "Rahul Sharma" });
  expect(again).toHaveTextContent("The server is busy");
  expect(await within(again).findByLabelText("Category")).toHaveValue("Food");
});

test("every line is listed in the order of the statement, and open ones stand out", async () => {
  page();
  const row = async (name: string) => (await screen.findByText(name)).closest("tr")!;
  const open = await row("Rahul Sharma");
  expect(open).toHaveClass("wants");
  expect(open).toHaveTextContent("Needs sorting");
  expect(open).toHaveTextContent("₹8,500.00"); // the balance after it
  expect(await row("Swiggy")).not.toHaveClass("wants");
  const names = screen.getAllByText(/^(Rahul Sharma|Swiggy|Infosys)$/).map((item) => item.firstChild?.textContent);
  expect(names).toEqual(["Rahul Sharma", "Swiggy", "Infosys"]);
  expect(screen.getByText("−₹500.00").closest("td")).toHaveClass("down");
  expect(screen.getByText("+₹5,000.00").closest("td")).toHaveClass("up");
});

test("a line can be sorted from the list, with all others of its payee", async () => {
  const sent = page();
  await userEvent.click(await screen.findByRole("button", { name: /^Sort Rahul Sharma on/ }));
  const dialog = await screen.findByRole("dialog", { name: "Rahul Sharma" });
  await userEvent.click(within(dialog).getByRole("button", { name: "Leave out" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call.startsWith("PATCH"))?.body).toMatchObject({ part: "ASK", is_left_out: true }),
  );
});

test("a payee can be skipped without an answer", async () => {
  const sent = page();
  await userEvent.click(await screen.findByRole("tab", { name: /To sort/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Sort Rahul Sharma" }));
  await userEvent.click(await screen.findByRole("button", { name: "Skip" }));
  expect(await screen.findByRole("dialog", { name: "Meera" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Skip" })).not.toBeInTheDocument(); // the last one
  expect(sent.some((item) => item.call.startsWith("PATCH"))).toBe(false);
});

const ask = (group = GROUP) => {
  const sent = fakeApi(BASE);
  const onDone = vi.fn();
  show(<StatementQuestion statement={STATEMENT} group={group} part="ASK" hasNext onDone={onDone} onClose={() => {}} />);
  return { sent, onDone };
};

test("single payments can get their own answer, which is not remembered for all", async () => {
  const { sent, onDone } = ask();
  await userEvent.click(await screen.findByText("Sort single payments"));
  await userEvent.click((await screen.findAllByRole("checkbox", { name: /₹500/ }))[0]);
  await choose(await screen.findByLabelText("Category"), "Food");
  await userEvent.click(screen.getByRole("button", { name: "Save 1 payment" }));
  await waitFor(() => expect(sent.some((item) => item.call.startsWith("PATCH"))).toBe(true));
  expect(sent.find((item) => item.call.startsWith("PATCH"))?.body).toMatchObject({
    line_ids: ["71"],
    category_id: "10",
    remember: false,
  });
  expect(onDone).not.toHaveBeenCalled(); // the other payment is still open
});

test("a cab says which one it is, and the switch isn't remembered by itself", async () => {
  const party = { id: "30", parent_id: null, key: "PARTY", name: "Party", is_hidden: false };
  const twin = { ...party, id: "31", parent_id: "30", key: "PARTY_FOOD", name: CATEGORIES.find((item) => item.id === "11")!.name };
  const sent = fakeApi({
    ...BASE,
    "GET /categories": [...CATEGORIES, party, twin],
    "GET /categories/suggestion": { category_id: "11", reason: "MERCHANT", options: ["11", "31"] },
  });
  const group = { ...GROUP, category_id: "11", reason: "MERCHANT" };
  show(
    <StatementQuestion statement={STATEMENT} group={group} part="SORTED" onDone={vi.fn()} onClose={vi.fn()} hasNext={false} />,
  );
  await userEvent.click(await screen.findByRole("button", { name: `Party: ${twin.name}` }));
  await waitFor(() => expect(screen.getByLabelText(/^Always use this/)).not.toBeChecked());
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PATCH /statements/5/lines")?.body).toMatchObject({
      category_id: "31",
      remember: false,
    }),
  );
});

test("a note can be added while sorting, and only what was typed is sent", async () => {
  const { sent } = ask({ ...GROUP, note: "Rent share" });
  const note = await screen.findByLabelText("Note");
  expect(note).toHaveValue("Rent share");
  await choose(await screen.findByLabelText("Category"), "Food");
  await userEvent.clear(note);
  await userEvent.type(note, "Dinner in Goa");
  await userEvent.click(screen.getByRole("button", { name: "Save and next" }));
  await waitFor(() => expect(sent.find((item) => item.call.startsWith("PATCH"))?.body).toMatchObject({ note: "Dinner in Goa" }));
});

test("notes that differ are kept unless another one is typed", async () => {
  const { sent } = ask({ ...GROUP, notes_differ: true });
  expect(await screen.findByText(/different notes now/)).toBeInTheDocument();
  await choose(await screen.findByLabelText("Category"), "Food");
  await userEvent.click(screen.getByRole("button", { name: "Save and next" }));
  await waitFor(() => expect(sent.some((item) => item.call.startsWith("PATCH"))).toBe(true));
  expect(sent.find((item) => item.call.startsWith("PATCH"))?.body).not.toHaveProperty("note");
});

test("money between own accounts asks for the other account", async () => {
  const { sent } = ask();
  await userEvent.click(await screen.findByRole("button", { name: "Between my accounts" }));
  await choose(await screen.findByLabelText("It went to"), "Visa");
  await userEvent.click(screen.getByRole("button", { name: "Save and next" }));
  await waitFor(() => expect(sent.some((item) => item.call.startsWith("PATCH"))).toBe(true));
  expect(sent.find((item) => item.call.startsWith("PATCH"))?.body).toMatchObject({
    kind: "TRANSFER",
    other_account_id: "2",
    category_id: null,
    remember: false,
  });
});

const DUPLICATES: Duplicate[] = [
  {
    line_date: "2024-01-05",
    amount: "-450.00",
    recorded: ["Dinner"],
    lines: [{ id: "90", payee: "Swiggy", description: "UPI-SWIGGY" }],
    keep: "RECORDED",
  },
  {
    line_date: "2024-01-08",
    amount: "-20.00",
    recorded: ["Tea"],
    lines: [
      { id: "91", payee: "Tea", description: "UPI/1/TEA" },
      { id: "92", payee: "Tea", description: "UPI/2/TEA" },
    ],
    keep: "STATEMENT",
  },
];
const withDuplicates = {
  "GET /statements/5/duplicates": { total: 2, items: DUPLICATES },
  "PATCH /statements/5/duplicates": { left_out: 1 },
};
const answers = (sent: ReturnType<typeof page>) => sent.find((item) => item.call === "PATCH /statements/5/duplicates")?.body;

test("duplicates are warned about, and one, both or all can be kept", async () => {
  const sent = page({ duplicates: 2, counts: { ...STATEMENT.counts, KNOWN: 2 } }, undefined, withDuplicates);
  expect(await screen.findByText(/2 possible duplicates: the same date and amount are in Kosh already. 2 won't be added\./)).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Check duplicates" }));
  const dinner = await screen.findByRole("group", { name: /5 Jan 2024/ });
  expect(dinner).toHaveTextContent("Dinner");
  expect(dinner).toHaveTextContent("UPI-SWIGGY");
  expect(within(dinner).getAllByRole("radio")).toHaveLength(2);
  expect(within(dinner).getByRole("radio", { name: /Keep one/ })).toBeChecked();
  const tea = screen.getByRole("group", { name: /8 Jan 2024/ });
  expect(within(tea).getByRole("radio", { name: /Keep 2/ })).toBeChecked();
  expect(within(tea).getByRole("radio", { name: /Keep all 3/ })).toBeInTheDocument();
  await userEvent.click(within(dinner).getByRole("radio", { name: /Keep both/ }));
  await userEvent.click(screen.getByRole("button", { name: "Save choice" }));
  await waitFor(() =>
    expect(answers(sent)).toEqual({ everything: null, choices: [{ line_date: "2024-01-05", amount: "-450.00", keep: "ALL" }] }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

test("one press answers for all duplicates, and single ones can still differ", async () => {
  const sent = page({ duplicates: 2 }, undefined, withDuplicates);
  await userEvent.click(await screen.findByRole("button", { name: "Check duplicates" }));
  await userEvent.click(await screen.findByRole("button", { name: "Keep all" }));
  const tea = screen.getByRole("group", { name: /8 Jan 2024/ });
  expect(within(tea).getByRole("radio", { name: /Keep all 3/ })).toBeChecked();
  await userEvent.click(within(tea).getByRole("radio", { name: /Keep one/ }));
  await userEvent.click(screen.getByRole("button", { name: "Save choice" }));
  await waitFor(() =>
    expect(answers(sent)).toEqual({ everything: "ALL", choices: [{ line_date: "2024-01-08", amount: "-20.00", keep: "RECORDED" }] }),
  );
});

test("a file that was just read asks about its duplicates at once", async () => {
  fakeApi({
    ...LOOKED,
    ...withDuplicates,
    "POST /statements": STATEMENT,
    "GET /statements/5": STATEMENT,
    "GET /statements/5/groups": { total: 1, items: [GROUP] },
  });
  show(
    <Routes>
      <Route path="/" element={<ImportStatement accountId="1" />} />
      <Route path="/statements/:id" element={<StatementPage />} />
    </Routes>,
  );
  await giveFile();
  await confirm();
  expect(await screen.findByRole("dialog", { name: "Possible duplicates" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Check duplicates" })).toBeInTheDocument();
});

test("without duplicates nothing is asked", async () => {
  page({ duplicates: 0, counts: { ...STATEMENT.counts, KNOWN: 0 } });
  await screen.findByText(/Every line was read/);
  expect(screen.queryByRole("button", { name: "Check duplicates" })).not.toBeInTheDocument();
});

test("what another statement has too is counted once, and can't be added again", async () => {
  const again = { ...GROUP, count: 1, same_as: "november.pdf" };
  const line = { ...PRINTED.items[0], part: "IMPORTED", same_as: "november.pdf", group: again };
  page({ duplicates: 0, counts: { ASK: 0, SORTED: 2, KNOWN: 0, IMPORTED: 4, LEFT_OUT: 0 } }, [again], {
    "GET /statements/5/all": { total: 1, items: [line] },
  });
  expect(await screen.findByText(/4 transactions came with another statement already. They are counted only once/)).toBeInTheDocument();
  expect(await screen.findByText("Counted already")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("tab", { name: /In another statement/ }));
  expect(await screen.findByText("From november.pdf")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /anyway/ })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add 2 transactions" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("4 transactions aren't added again");
});

test("without an overlap nothing is said about other statements", async () => {
  page();
  await screen.findByText(/Every line was read/);
  expect(screen.queryByRole("tab", { name: /In another statement/ })).not.toBeInTheDocument();
});

test("adding says what happens to open lines, and lets the account start earlier", async () => {
  const sent = page({ can_start_here: true, account_starts: "2024-01-20" }, undefined, {
    "POST /statements/5/save": { ...STATEMENT, status: "SAVED" },
  });
  await userEvent.click(await screen.findByRole("button", { name: "Add 5 transactions" }));
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveTextContent("3 lines are still open. They are added without a category");
  expect(dialog).toHaveTextContent("1 duplicate isn't added, because Kosh has it already");
  expect(within(dialog).getByRole("checkbox")).toBeChecked();
  await userEvent.click(within(dialog).getByRole("button", { name: "Add 5 transactions" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /statements/5/save")?.body).toEqual({ start_here: true }));
});

test("problems with the file are named", async () => {
  page({ breaks: 1, unread: 2, names_account: false });
  expect(await screen.findByText(/doesn't follow in 1 place/)).toBeInTheDocument();
  expect(screen.getByText(/2 lines couldn't be read/)).toBeInTheDocument();
  expect(screen.getByText(/last 4 digits of HDFC aren't in this file/)).toBeInTheDocument();
  expect(screen.queryByText(/Every line was read/)).not.toBeInTheDocument();
});

test("a saved statement can be undone, not sorted, and a card's payments are compared with its bill", async () => {
  page({ status: "SAVED", off_by: "-500.00" });
  expect(await screen.findByText(/payments below differ by ₹500.00 from the total due/)).toBeInTheDocument();
  expect(screen.getByText("Undo this import")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^(Sort|Change|Add)/ })).not.toBeInTheDocument();
});

test("an account is downloaded for the chosen days", async () => {
  const sent = fakeApi({ ...BASE, "GET /accounts/1/statement/file": () => new Response("Date\n") });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => {} }));
  const press = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  show(<DownloadStatement account={ACCOUNT} />);
  await userEvent.click(screen.getByRole("button", { name: "Download" }));
  await userEvent.type(screen.getByLabelText("From, optional"), "2024-01-05");
  await userEvent.click(screen.getByRole("button", { name: "Download CSV" }));
  await waitFor(() => expect(press).toHaveBeenCalled());
  expect(sent.find((item) => item.call.endsWith("/file"))?.url).toContain("since=2024-01-05");
});
