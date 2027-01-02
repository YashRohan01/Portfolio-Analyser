import type { Id } from "../api/client";
import type { ReactNode } from "react";
import type { Part } from "../api/chat";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { EntryInput } from "../api/entries";
import type { InvestmentDraft, VoiceDraft } from "../api/voice";
import { toWav } from "../lib/recorder";
import { saveTurn, voiceTurn } from "../lib/turn";
import { fakeApi, show } from "../test/render";
import { ChatHost } from "./Chat";
import { AddMoney } from "./AddMoney";
import { AddSip } from "./AddSip";
import { AddTransaction } from "./AddTransaction";
import { choose } from "../test/choose";

const recorder = vi.hoisted(() => ({ record: vi.fn(), canRecord: vi.fn() }));
vi.mock("../lib/recorder", async (original) => ({ ...(await original<object>()), ...recorder }));

const account = (id: Id, name: string, more = {}) => ({
  id,
  name,
  type: "SAVINGS",
  closed_on: null,
  balance: "3200.00",
  last_used: false,
  ...more,
});

const draft = (more: Partial<VoiceDraft> = {}): VoiceDraft => ({
  request_id: "9",
  transcript: "Paid 450 to Swiggy from HDFC yesterday",
  kind: "EXPENSE",
  amount: "450.00",
  account_id: "1",
  to_account_id: null,
  entry_date: "2024-01-30",
  payee: "Swiggy",
  note: null,
  highlights: [],
  ...more,
});

const heard = (...parts: Part[]) => ({ request_id: "9", transcript: "What was said", parts });
const money = (more: Partial<VoiceDraft> = {}) => heard({ type: "MONEY", draft: draft(more) });
const invested = (more: Partial<InvestmentDraft> = {}) => heard({ type: "INVESTMENT", draft: told(more) });
const open = (ui: ReactNode) => show(<ChatHost>{ui}</ChatHost>);

const answers = (more: Record<string, unknown> = {}) => ({
  "GET /voice": { enabled: true, max_seconds: 30, investment_seconds: 90, sent_to: ["NVIDIA", "Groq"] },
  "GET /accounts": [account("1", "HDFC"), account("2", "ICICI", { last_used: true })],
  "GET /categories": [{ id: "1", key: "FOOD", parent_id: null, name: "Food", is_hidden: false }],
  "GET /entries/payees": [],
  "GET /categories/suggestion": { category_id: "1", reason: "MERCHANT", options: [] },
  "POST /entries/check": [],
  "POST /entries": { id: "1" },
  "POST /chat/spoken": money(),
  ...more,
});

const cancel = vi.fn();
beforeEach(() => {
  saveTurn.reset();
  voiceTurn.reset();
  cancel.mockReset();
  recorder.canRecord.mockReturnValue(true);
  recorder.record.mockReset().mockResolvedValue({ stop: async () => new Blob(["wav"]), cancel });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const speak = async (name = "Speak transactions") => {
  await userEvent.click(await screen.findByRole("button", { name }));
  await screen.findByText("Listening");
  await userEvent.click(screen.getByRole("button", { name: "Done speaking" }));
};

test("a spoken expense fills the form and is saved with one tap", async () => {
  const sent = fakeApi(answers());
  open(<AddMoney />);
  await speak();
  expect(await screen.findByLabelText("Amount (₹)")).toHaveValue("450.00");
  expect(screen.getByText("“Paid 450 to Swiggy from HDFC yesterday”", { exact: false })).toBeInTheDocument();
  expect(screen.getByLabelText("Paid from")).toHaveValue("1");
  expect(screen.getByLabelText("Date")).toHaveValue("2024-01-30");
  expect(screen.getByLabelText("Paid to")).toHaveValue("Swiggy");
  await waitFor(() => expect(screen.getByLabelText("Category")).toHaveValue("Food"));
  expect(sent.some((item) => item.call === "POST /entries")).toBe(false);
  // Speaking and saving wait separately, so this works at once
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /entries")?.body).toMatchObject({
      voice_request_id: "9",
      amount: "450.00",
      payee: "Swiggy",
      category_id: "1",
    }),
  );
});

test("sends the account of the page", async () => {
  fakeApi(answers());
  const spy = vi.spyOn(FormData.prototype, "append");
  open(<AddMoney accountId="2" />);
  await speak();
  await screen.findByLabelText("Amount (₹)");
  expect(spy.mock.calls.map(([name, value]) => [name, typeof value === "string" ? value : "file"])).toEqual([
    ["file", "file"],
    ["account_id", "2"],
    ["about", "MONEY"],
  ]);
  spy.mockRestore();
});

test("what isn't sure is pointed out until it is changed", async () => {
  fakeApi(
    answers({
      "POST /chat/spoken": money({
        amount: null,
        account_id: null,
        highlights: [
          { field: "amount", text: "No amount was heard. Type it." },
          { field: "account_id", text: "More than one account fits: HDFC or ICICI. Choose one." },
          { field: "to_account_id", text: "Choose the account the money went to." },
        ],
      }),
    }),
  );
  open(<AddMoney />);
  await speak();
  const amount = await screen.findByLabelText("Amount (₹)");
  expect(amount).toHaveAccessibleDescription("No amount was heard. Type it.");
  expect(screen.queryByText("Choose the account the money went to.")).not.toBeInTheDocument();
  fireEvent.change(amount, { target: { value: "450" } });
  expect(amount).not.toHaveAccessibleDescription();
  const from = screen.getByLabelText("Paid from");
  expect(from).toHaveValue("");
  expect(from).toBeRequired();
  await choose(from, "ICICI");
  expect(screen.queryByText(/More than one account fits/)).not.toBeInTheDocument();
});

test("the words decide whether it is an expense, income or a transfer", async () => {
  fakeApi(answers({ "POST /chat/spoken": money({ kind: "TRANSFER", payee: null, to_account_id: "2" }) }));
  open(<AddMoney />);
  await speak();
  expect(await screen.findByLabelText("To")).toHaveValue("2");
  expect(screen.getByRole("button", { name: "Transfer" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Save transfer" })).toBeInTheDocument();
});

test("counts down when it is too soon, and never records in between", async () => {
  fakeApi(answers());
  voiceTurn.used();
  open(<AddMoney />);
  fireEvent.click(await screen.findByRole("button", { name: "Speak transactions" }));
  expect(screen.getByText("Ready in 5 seconds")).toBeInTheDocument();
  expect(recorder.record).not.toHaveBeenCalled();
  act(() => voiceTurn.reset());
  expect(await screen.findByText("Listening")).toBeInTheDocument();
});

test("says what went wrong, and typing still works", async () => {
  const down = () =>
    new Response(JSON.stringify({ detail: "Speech is not available right now. Try again in a while, or type it instead." }), {
      status: 503,
    });
  fakeApi(answers({ "POST /chat/spoken": down }));
  open(<AddMoney />);
  await speak();
  expect(await screen.findByRole("alert")).toHaveTextContent("Speech is not available right now");
  expect(screen.getByRole("button", { name: /Ready in/ })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Type instead" }));
  expect(await screen.findByLabelText("Amount (₹)")).toHaveValue("");
});

test("explains a microphone that the browser blocks", async () => {
  recorder.record.mockRejectedValue(new DOMException("no", "NotAllowedError"));
  fakeApi(answers());
  open(<AddMoney />);
  await userEvent.click(await screen.findByRole("button", { name: "Speak transactions" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("The browser may not use the microphone");
});

test("closing turns the microphone off", async () => {
  const sent = fakeApi(answers());
  open(<AddMoney />);
  await userEvent.click(await screen.findByRole("button", { name: "Speak transactions" }));
  await screen.findByText("Listening");
  fireEvent.click(screen.getByText("Close"));
  expect(cancel).toHaveBeenCalled();
  expect(sent.some((item) => item.call === "POST /chat/spoken")).toBe(false);
});

test("stops by itself after 90 seconds", async () => {
  const sent = fakeApi(answers());
  open(<AddMoney />);
  const button = await screen.findByRole("button", { name: "Speak transactions" });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.click(button);
  await act(() => vi.advanceTimersByTimeAsync(100)); // the microphone turns on
  await act(() => vi.advanceTimersByTimeAsync(84_000));
  expect(screen.getByText(/Stops by itself in/)).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(7_000));
  await waitFor(() => expect(sent.filter((item) => item.call === "POST /chat/spoken")).toHaveLength(1));
});

const FUND = { scheme_code: 100, scheme_name: "Alpha Mid Cap Fund" };
const told = (more: Partial<InvestmentDraft> = {}): InvestmentDraft => ({
  request_id: "12",
  transcript: "SIP of 1,000 in Alpha Mid Cap",
  kind: "FUND",
  name: "Alpha Mid Cap",
  fund: FUND,
  stock: null,
  sip: {
    amount: "1000",
    quantity: null,
    interval_count: 1,
    interval_unit: "MONTH",
    repeat_on: "SAME_DAY",
    start_date: "2024-01-17",
    end_date: "2024-03-17",
    installment_count: null,
  },
  changes: [{ from_date: "2024-02-17", to_date: "2024-02-17", skipped: false, amount: null, times: "1.5", moved_to: "2024-02-05" }],
  trades: [{ kind: "SELL", date: "2024-03-25", amount: "700", units: null, everything: false }],
  account_id: "1",
  notes: [],
  ...more,
});

const planned = (sequence: number, date: string) => ({
  sequence,
  date,
  selected: true,
  is_past: true,
  note: null,
  nav: "10",
  nav_date: date,
  units: "100",
});
const DATES = [planned(2, "2024-03-17"), planned(1, "2024-02-17"), planned(0, "2024-01-17")];
const TOTALS = { invested: "2800", units: "280", sold: "700", with_earlier: false, problem: null };
const SALE = { nav: "10", nav_date: "2024-03-26", amount: "700", units: "70", note: null };

const investing = (more: Record<string, unknown> = {}) =>
  answers({
    "POST /chat/spoken": invested(),
    "POST /sips/preview": {
      frequency: "Every month",
      first_nav_date: "2020-01-01",
      warning: null,
      total: 3,
      selected: 3,
      selected_past: 3,
      past_amount: "3000",
      past_invested: "3000",
      quantity: null,
      last_date: "2024-03-17",
      last_past_date: "2024-03-17",
      next_date: null,
      before: null,
      after: null,
      first: DATES[2],
      items: DATES,
    },
    "POST /sips/preview/told": {
      changed: [{ planned: DATES[1], row: { ...DATES[1], date: "2024-02-05", nav_date: "2024-02-05", own_amount: "1500" } }],
      added: [],
      sales: [{ date: "2024-03-25", amount: "700", units: null, everything: false, after: 2 }],
      missed: ["No purchase was planned on 3 Jun 2024, so it couldn't be skipped."],
    },
    "POST /sips/totals": { ...TOTALS, trades: [SALE] },
    "POST /sips": { id: "7" },
    ...more,
  });

test("a spoken SIP goes straight to its list, the latest first, with what was moved and sold", async () => {
  const sent = fakeApi(investing());
  open(<AddSip />);
  await speak("Speak a SIP, purchase or change");
  expect(await screen.findByText("Received from sales")).toBeInTheDocument();
  const dates = screen.getAllByLabelText(/^Date of/).map((box) => (box as HTMLInputElement).value);
  expect(dates).toEqual(["2024-03-25", "2024-03-17", "2024-02-05", "2024-01-17"]);
  expect(screen.getByLabelText("Amount of purchase 2")).toHaveValue("1,500");
  expect(screen.getByLabelText("Units of the sale on 25 March 24")).toHaveValue("70");
  expect(screen.getByText(/No purchase was planned on 3 Jun 2024/)).toBeInTheDocument();
  expect(sent.find((item) => item.call === "POST /sips/preview")?.body).toMatchObject({ end_date: "2024-03-17", interval_unit: "MONTH" });
  expect(sent.some((item) => item.call === "POST /sips")).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /sips")?.body).toMatchObject({
      scheme_code: 100,
      voice_request_id: "12",
      account_id: "1",
      changed: [{ sequence: 1, date: "2024-02-05", amount: "1500" }],
      sales: [{ date: "2024-03-25", amount: "700" }],
    }),
  );
});

test("a SIP with something unclear stops at the first step and says what", async () => {
  const notes = [{ field: "name", text: "No fund was found for “Alfa”. Choose it." }];
  const sent = fakeApi(investing({ "POST /chat/spoken": invested({ fund: null, notes }) }));
  open(<AddSip />);
  await speak("Speak a SIP, purchase or change");
  expect(await screen.findByText(/No fund was found for/)).toBeInTheDocument();
  expect(screen.getByLabelText("Amount each time (₹)")).toHaveValue("1,000");
  expect(screen.getByLabelText("First purchase")).toHaveValue("2024-01-17");
  expect(sent.some((item) => item.call === "POST /sips/preview")).toBe(false);
});

test("spoken purchases and sales are checked together, on the fund of the page", async () => {
  const trades: InvestmentDraft["trades"] = [
    { kind: "BUY", date: "2024-01-17", amount: "5000", units: null, everything: false },
    { kind: "SELL", date: "2024-03-25", amount: "700", units: null, everything: false },
  ];
  const sent = fakeApi(
    investing({
      "POST /chat/spoken": invested({ fund: null, name: null, sip: null, changes: [], trades }),
      "POST /trades/totals": { ...TOTALS, trades: [SALE, { ...SALE, amount: "5000", units: "500" }] },
      "POST /trades": null,
    }),
  );
  open(<AddTransaction fund={FUND} />);
  await speak("Speak a SIP, purchase or change");
  expect(await screen.findByLabelText("Fund")).toHaveValue("Alpha Mid Cap Fund");
  const dates = screen.getAllByLabelText(/^Date of/).map((box) => (box as HTMLInputElement).value);
  expect(dates).toEqual(["2024-03-25", "2024-01-17"]);
  await waitFor(() => expect(screen.getByLabelText("Units of the purchase on 17 January 24")).toHaveValue("500"));
  expect(screen.getByText("Units you have now").closest("div")).toHaveTextContent("280");
  await userEvent.click(screen.getByRole("button", { name: "Add a purchase" }));
  expect(screen.getByRole("button", { name: "Save 3 transactions" })).toHaveAccessibleDescription(
    /Enter the amount or the units of the purchase/,
  );
  await userEvent.click(screen.getByRole("button", { name: "Remove purchase 3" }));
  await userEvent.click(screen.getByRole("button", { name: "Save 2 transactions" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /trades")?.body).toEqual({
      scheme_code: 100,
      account_id: "1",
      voice_request_id: "12",
      trades: [
        { kind: "SELL", date: "2024-03-25", amount: "700" },
        { kind: "BUY", date: "2024-01-17", amount: "5000" },
      ],
    }),
  );
});

const drafts = [
  draft({ transcript: "450 to Swiggy" }),
  draft({ transcript: "200 to Uber", payee: "Uber", amount: "200.00" }),
  draft({ transcript: "99 for parking", payee: "Parking", amount: "99.00" }),
];

test("several transactions are checked one by one and saved together", async () => {
  const sent = fakeApi(answers({ "POST /chat/spoken": heard({ type: "TRANSACTIONS", drafts }), "POST /entries/several": null }));
  open(<AddMoney />);
  await speak();
  expect(await screen.findByText("Transaction 1 of 3")).toBeInTheDocument();
  expect(screen.queryByText(/Step 1/)).not.toBeInTheDocument();
  expect(screen.getByLabelText("Paid to")).toHaveValue("Swiggy");
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("Transaction 2 of 3")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Amount (₹)"), { target: { value: "250" } });
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.getByLabelText("Paid to")).toHaveValue("Swiggy");
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByLabelText("Amount (₹)")).toHaveValue("250"); // what was typed is still there
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("Transaction 3 of 3")).toBeInTheDocument();
  expect(sent.some((item) => item.call === "POST /entries/several")).toBe(false);
  await userEvent.click(within(screen.getByRole("dialog", { name: "Add 3 transactions" })).getByRole("button", { name: "Save all 3" }));
  await waitFor(() => expect(sent.some((item) => item.call === "POST /entries/several")).toBe(true));
  const { entries } = sent.find((item) => item.call === "POST /entries/several")!.body as { entries: EntryInput[] };
  expect(entries.map((item) => [item.payee, item.amount, item.account_id, item.voice_request_id])).toEqual([
    ["Swiggy", "450.00", "1", "9"],
    ["Uber", "250", "1", "9"],
    ["Parking", "99.00", "1", "9"],
  ]);
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument()); // everything closes
});

test("one of several can be left out", async () => {
  const sent = fakeApi(answers({ "POST /chat/spoken": heard({ type: "TRANSACTIONS", drafts: drafts.slice(0, 2) }), "POST /entries/several": null }));
  open(<AddMoney />);
  await speak();
  await userEvent.click(await screen.findByRole("button", { name: "Leave out" }));
  expect(screen.getByLabelText("Paid to")).toHaveValue("Uber");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /entries/several")?.body).toMatchObject({ entries: [{ payee: "Uber" }] }));
});

test("the microphone for transactions changes SIPs too, and the card stays open to confirm", async () => {
  fakeApi(answers({ "POST /chat/spoken": heard({ type: "TEXT", text: "3 SIPs would change." }) }));
  open(<AddMoney />);
  await speak();
  expect(await screen.findByText("3 SIPs would change.")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Ask Kosh" })).toBeInTheDocument();
  expect(screen.queryByLabelText("Amount (₹)")).not.toBeInTheDocument();
});

test.each([
  ["voice isn't set up", false, true],
  ["the browser can't record", true, false],
])("hides the microphones when %s", async (_, enabled, canRecord) => {
  recorder.canRecord.mockReturnValue(canRecord);
  const sent = fakeApi(answers({ "GET /voice": { enabled, max_seconds: 30, investment_seconds: 90, sent_to: ["NVIDIA", "Groq"] } }));
  open(<AddMoney />);
  await waitFor(() => expect(sent).toHaveLength(1));
  await act(async () => {});
  expect(screen.queryByRole("button", { name: /Speak/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add transaction" })).toBeInTheDocument();
});

test("writes 16 kHz mono WAV and cuts it at the limit", async () => {
  const blob = toWav(new Float32Array(16_000 * 3).fill(2), 2);
  const buffer = await new Promise<ArrayBuffer>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.readAsArrayBuffer(blob);
  });
  const view = new DataView(buffer);
  expect(buffer.byteLength).toBe(44 + 2 * 32_000);
  expect([view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)]).toEqual([1, 16_000, 16]);
  expect(view.getInt16(44, true)).toBe(0x7fff); // too loud is held at the loudest, not wrapped around
});
