import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Part } from "../api/chat";
import type { VoiceDraft } from "../api/voice";
import type { ChangedPayment } from "../api/paymentChanges";
import { saveTurn, voiceTurn } from "../lib/turn";
import { ACCOUNT } from "../test/accounts";
import { fakeApi, show } from "../test/render";
import { ChatButton, ChatHost } from "./Chat";
import { HOLD_TIME } from "./HoldButton";

const recorder = vi.hoisted(() => ({ record: vi.fn(), canRecord: vi.fn() }));
vi.mock("../lib/recorder", async (original) => ({ ...(await original<object>()), ...recorder }));

beforeEach(() => {
  saveTurn.reset();
  voiceTurn.reset();
  recorder.canRecord.mockReturnValue(true);
  recorder.record.mockReset().mockResolvedValue({ stop: async () => new Blob(["wav"]), cancel: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());

const terms = (amount: string) => ({
  amount,
  quantity: null,
  frequency: "Every month",
  interval_count: 1,
  interval_unit: "MONTH" as const,
  next_date: "2099-02-05",
  end_date: null,
  account_name: "HDFC",
  status: "ACTIVE" as const,
});
const raised = (ref: string, name: string, from: string, to: string, more: Partial<ChangedPayment> = {}): ChangedPayment => ({
  kind: "SIP",
  ref,
  name,
  sip_kind: "FUND",
  issuer: null,
  before: terms(from),
  after: terms(to),
  change: { sip_id: ref, amount: to },
  is_sure: true,
  ...more,
});

function open(parts: Part[], more: Record<string, unknown> = {}, at = "/") {
  const sent = fakeApi({
    "GET /voice": { enabled: true, max_seconds: 30, investment_seconds: 90, sent_to: ["Groq"] },
    "GET /accounts": [ACCOUNT],
    "POST /chat": (body: { text: string }) => ({ request_id: "r1", transcript: body.text, parts }),
    "POST /chat/spoken": { request_id: "r2", transcript: "raise my SIPs", parts },
    ...more,
  });
  show(
    <ChatHost>
      <ChatButton />
    </ChatHost>,
    at,
  );
  return { sent, body: (call: string) => sent.find((item) => item.call === call)?.body };
}

test("says how many were found, what stays, and saves told transactions without opening them", async () => {
  const draft = (payee: string, amount: string): VoiceDraft => ({
    request_id: "r1",
    transcript: payee,
    kind: "EXPENSE",
    amount,
    account_id: ACCOUNT.id,
    to_account_id: null,
    entry_date: "2024-01-30",
    payee,
    note: null,
    highlights: [],
  });
  const { body } = open(
    [
      { type: "PAYMENTS", changes: SIPS, notes: [], left_out: ["Gamma Fund"] },
      { type: "TRANSACTIONS", drafts: [draft("Swiggy", "450"), draft("Uber", "200")] },
    ],
    { "POST /entries/several": null },
  );
  await say("All SIPs plus 500 except this one, and I paid 450 to Swiggy and 200 to Uber");
  expect(await screen.findByRole("heading", { name: "2 SIPs found" })).toBeInTheDocument();
  expect(screen.getByText("Stays as it is: Gamma Fund")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "2 transactions found" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save all 2" }));
  expect(await screen.findByText("2 transactions added", { selector: ".chat-done" })).toBeInTheDocument();
  const { entries } = body("POST /entries/several") as { entries: object[] };
  expect(entries).toHaveLength(2);
  expect(entries[0]).not.toHaveProperty("category_id"); // so that Kosh suggests it
});

async function say(text: string) {
  if (!screen.queryByLabelText("Your message")) await userEvent.click(await screen.findByRole("button", { name: "Ask Kosh" }));
  await userEvent.type(screen.getByLabelText("Your message"), `${text}{Enter}`);
}

const SIPS = [raised("a", "Alpha Fund", "1000.00", "1500.00"), raised("b", "Beta Fund", "2000.00", "2500.00")];

test("all SIPs are raised after the old and the new are confirmed", async () => {
  const { sent, body } = open([{ type: "PAYMENTS", changes: SIPS, notes: [] }], { "POST /recurring/changes": null });
  await say("Increase all my mutual fund SIPs by 500 rupees");
  const alpha = (await screen.findByText("Alpha Fund")).closest("li")!;
  expect(alpha).toHaveTextContent(/Until now₹1,000every month.*From now on/);
  expect(within(alpha).getByLabelText("New amount for Alpha Fund")).toHaveValue("1,500");
  expect(screen.getByText(/In all/)).toHaveTextContent("In all ₹3,000 becomes ₹4,000 every month, ₹1,000 more.");
  expect(body("POST /chat")).toEqual({ text: "Increase all my mutual fund SIPs by 500 rupees", earlier: [] });
  expect(sent.some((item) => item.call === "POST /recurring/changes")).toBe(false);
  await userEvent.click(screen.getByRole("button", { name: "Confirm 2 changes" }));
  await waitFor(() =>
    expect(body("POST /recurring/changes")).toEqual({
      changes: [
        { sip_id: "a", amount: "1500.00" },
        { sip_id: "b", amount: "2500.00" },
      ],
      voice_request_id: "r1",
    }),
  );
  expect(await screen.findByText("2 SIPs changed", { selector: ".chat-done" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Confirm/ })).not.toBeInTheDocument();
});

test("“this SIP” is the one whose page is open, and new dates say what they undo", async () => {
  const schedule = { next_date: "2024-02-12", interval_count: 1, interval_unit: "MONTH" as const, repeat_on: "SAME_WEEKDAY" as const };
  const moved = raised("a", "Alpha Fund", "1000.00", "2500.00", { change: { sip_id: "a", amount: "2500.00", schedule } });
  moved.after = { ...moved.after, frequency: "Every month on the second Monday", next_date: "2024-02-12" };
  const { body } = open([{ type: "PAYMENTS", changes: [moved], notes: [] }], {}, "/sips/a");
  await say("Update this SIP to 2.5k a month and shift it to the second Monday of every month");
  expect((await screen.findByText("Alpha Fund")).closest("li")).toHaveTextContent(/every month on the second Monday.*12 Feb 2024/);
  expect(body("POST /chat").sip_id).toBe("a");
  expect(screen.getByText(/skipped or changed go back to normal/)).toBeInTheDocument();
  expect(screen.getByText(/Everything else stays as it is/)).toBeInTheDocument();
});

test("one can be left out and another gets its own amount", async () => {
  const { body } = open([{ type: "PAYMENTS", changes: SIPS, notes: [] }], { "POST /recurring/changes": null });
  await say("Raise them");
  const input = await screen.findByLabelText("New amount for Alpha Fund");
  await userEvent.clear(input);
  await userEvent.type(input, "1700");
  await userEvent.click(screen.getByRole("checkbox", { name: /Beta Fund/ }));
  await userEvent.click(screen.getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(body("POST /recurring/changes").changes).toEqual([{ sip_id: "a", amount: "1700" }]));
});

test("what isn't clear is not ticked, and nothing can be confirmed until it is", async () => {
  const unsure = SIPS.map((item) => ({ ...item, is_sure: false }));
  open([{ type: "PAYMENTS", changes: unsure, notes: ["Check the amounts."] }]);
  await say("Raise Beta");
  expect(await screen.findByText("Check the amounts.")).toBeInTheDocument();
  for (const box of screen.getAllByRole("checkbox")) expect(box).not.toBeChecked();
  expect(screen.getByText("Alpha Fund").closest("li")).toHaveTextContent(/From now on₹1,500every month/);
  expect(screen.getByRole("button", { name: "Confirm" })).toHaveAttribute("aria-disabled", "true");
});

test("the message before goes along, so that “it” is understood", async () => {
  const { sent } = open([{ type: "TEXT", text: "Which one?" }]);
  await say("Raise Alpha by 500");
  await screen.findByText("Which one?");
  await say("make it 700");
  await waitFor(() => expect(sent.filter((item) => item.call === "POST /chat")).toHaveLength(2));
  expect(sent.filter((item) => item.call === "POST /chat")[1].body).toEqual({ text: "make it 700", earlier: ["Raise Alpha by 500"] });
  // It is all still there after closing
  await screen.findByText("make it 700", { selector: ".chat-said" });
  await userEvent.click(screen.getByRole("button", { name: "Close" }));
  await userEvent.click(screen.getByRole("button", { name: "Ask Kosh" }));
  expect(screen.getByText("Raise Alpha by 500")).toBeInTheDocument();
});

test("a spoken message is sent with a second press", async () => {
  const { sent } = open([{ type: "PAYMENTS", changes: SIPS, notes: [] }]);
  await userEvent.click(await screen.findByRole("button", { name: "Ask Kosh" }));
  await userEvent.click(screen.getByRole("button", { name: "Speak" }));
  await userEvent.click(await screen.findByRole("button", { name: "Stop and send" }));
  expect(await screen.findByText("raise my SIPs")).toBeInTheDocument();
  expect(sent.some((item) => item.call === "POST /chat/spoken")).toBe(true);
});

test("a failed message stays in the box", async () => {
  const refused = () => new Response(JSON.stringify({ detail: "Many people are speaking right now." }), { status: 429 });
  open([], { "POST /chat": refused });
  await say("Pause my Axis SIP");
  expect(await screen.findByText("Many people are speaking right now.")).toBeInTheDocument();
  expect(screen.getByLabelText("Your message")).toHaveValue("Pause my Axis SIP");
});

test("several transactions are ticked and held to delete", async () => {
  const found = ["450", "320"].map((amount) => ({
    thing: "TRANSACTION" as const,
    ref: amount,
    name: "Swiggy",
    detail: `₹${amount}`,
    entry: null,
  }));
  const { sent } = open([{ type: "DELETE", found, total: 2, is_sure: false }], { "DELETE /entries/450": null });
  await say("Delete Swiggy");
  const hold = await screen.findByRole("button", { name: "Hold to delete" });
  expect(hold).toBeDisabled();
  await userEvent.click(screen.getByRole("checkbox", { name: /₹450/ }));
  fireEvent.pointerDown(hold, { button: 0 });
  await act(() => new Promise((done) => setTimeout(done, HOLD_TIME + 50)));
  expect(await screen.findByText("1 transaction deleted", { selector: ".chat-done" })).toBeInTheDocument();
  expect(sent.filter((item) => item.call.startsWith("DELETE")).map((item) => item.call)).toEqual(["DELETE /entries/450"]);
});

test("a rule is saved with the past transactions, unless they are left out", async () => {
  const part: Part = {
    type: "STEP",
    step: "ADD_RULE",
    title: "Category for Anthropic",
    before: null,
    after: "Bills › Subscriptions",
    ref: null,
    values: { name: "Anthropic", category_id: "c1" },
  };
  const { body } = open([part], { "POST /rules": { changed: 2 } });
  await say("Always put Anthropic under subscriptions");
  await userEvent.click(await screen.findByRole("button", { name: "Save rule" }));
  await waitFor(() =>
    expect(body("POST /rules")).toEqual({
      kind: "EXPENSE",
      match: "PAYEE",
      text: "Anthropic",
      category_id: "c1",
      apply_to: "UNCATEGORISED",
    }),
  );
  expect(await screen.findByText("Rule saved", { selector: ".chat-done" })).toBeInTheDocument();
});

test("something new opens its form with what was said, and is ticked off once saved", async () => {
  const part: Part = { type: "FORM", thing: "LOAN", found: [], values: { name: "Car loan", amount: "500000.00" } };
  const { body } = open([part], { "POST /loans": null });
  await say("Add a car loan of 5 lakh");
  await userEvent.click(await screen.findByRole("button", { name: "Fill in the rest" }));
  expect(screen.getByLabelText("Name")).toHaveValue("Car loan");
  expect(screen.getByLabelText("Amount owed (₹)")).toHaveValue("5,00,000");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await userEvent.click(screen.getByRole("button", { name: "Save loan" }));
  await waitFor(() => expect(body("POST /loans")).toMatchObject({ name: "Car loan", owed: "500000" }));
  expect(await screen.findByText("New loan added")).toBeInTheDocument();
});

test("a new EMI from the chat is compared with the old one before it is saved", async () => {
  const loan = { id: "l1", name: "Home loan", lender: "SBI", emi: "18000.00", emi_day: 5, account_id: null, account_name: null };
  const found = [{ thing: "LOAN" as const, ref: "l1", name: "Home loan", detail: "SBI", entry: null }];
  const { body } = open([{ type: "FORM", thing: "LOAN", found, values: { amount: "20000.00" } }], {
    "GET /loans": [{ ...loan, owed: "900000.00", updated_on: "2024-01-31", next_due: null }],
    "PUT /loans/l1": null,
  });
  await say("Home loan EMI 20000");
  await userEvent.click(await screen.findByRole("button", { name: /Home loan/ }));
  await userEvent.click(await screen.findByRole("button", { name: "Save changes" }));
  const card = screen.getByRole("dialog", { name: "Is this right?" });
  expect(card).toHaveTextContent(/Until now₹18,000.*From now on₹20,000/);
  await userEvent.click(within(card).getByRole("button", { name: "Confirm" }));
  await waitFor(() => expect(body("PUT /loans/l1")).toMatchObject({ emi: "20000" }));
});

test("without a model there is no chat", async () => {
  const { sent } = open([], { "GET /voice": { enabled: false, max_seconds: 30, investment_seconds: 90, sent_to: [] } });
  await waitFor(() => expect(sent.length).toBe(1));
  expect(screen.queryByRole("button", { name: "Ask Kosh" })).not.toBeInTheDocument();
});
