import type { Id } from "../api/client";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { VoiceDraft } from "../api/voice";
import { toWav } from "../lib/recorder";
import { saveTurn, voiceTurn } from "../lib/turn";
import { fakeApi, show } from "../test/render";
import { AddMoney } from "./AddMoney";
import { MoneyForm } from "./MoneyForm";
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
  kind_said: null,
  amount: "450.00",
  account_id: "1",
  to_account_id: null,
  entry_date: "2024-01-30",
  payee: "Swiggy",
  note: null,
  highlights: [],
  ...more,
});

const answers = (more: Record<string, unknown> = {}) => ({
  "GET /voice": { enabled: true, max_seconds: 30, sent_to: ["NVIDIA", "Groq"] },
  "GET /accounts": [account("1", "HDFC"), account("2", "ICICI", { last_used: true })],
  "GET /categories": [{ id: "1", key: "FOOD", parent_id: null, kind: "EXPENSE", name: "Food", is_hidden: false }],
  "GET /entries/payees": [],
  "GET /categories/suggestion": { category_id: "1", reason: "MERCHANT", options: [] },
  "POST /entries/check": [],
  "POST /entries": { id: "1" },
  "POST /voice/transactions": draft(),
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

const speak = async (name = "Speak an expense") => {
  await userEvent.click(await screen.findByRole("button", { name }));
  await screen.findByText("Listening");
  await userEvent.click(screen.getByRole("button", { name: "Done speaking" }));
};

test("a spoken expense fills the form and is saved with one tap", async () => {
  const sent = fakeApi(answers());
  show(<AddMoney />);
  await speak();
  expect(await screen.findByLabelText("Amount (₹)")).toHaveValue(450);
  expect(screen.getByText("“Paid 450 to Swiggy from HDFC yesterday”", { exact: false })).toBeInTheDocument();
  expect(screen.getByLabelText("Paid from")).toHaveValue("1");
  expect(screen.getByLabelText("Date")).toHaveValue("2024-01-30");
  expect(screen.getByLabelText("Paid to")).toHaveValue("Swiggy");
  await waitFor(() => expect(screen.getByLabelText("Category")).toHaveValue("1"));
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

test("sends the button that was pressed and the account of the page", async () => {
  fakeApi(answers());
  const spy = vi.spyOn(FormData.prototype, "append");
  show(<AddMoney accountId="2" />);
  await speak("Speak income");
  await screen.findByLabelText("Amount (₹)");
  expect(spy.mock.calls.map(([name, value]) => [name, typeof value === "string" ? value : "file"])).toEqual([
    ["file", "file"],
    ["kind", "INCOME"],
    ["account_id", "2"],
  ]);
  spy.mockRestore();
});

test("what isn't sure is pointed out until it is changed", async () => {
  fakeApi(
    answers({
      "POST /voice/transactions": draft({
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
  show(<AddMoney />);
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

test("asks when the words disagree with the button", async () => {
  fakeApi(answers());
  show(<MoneyForm spoken={draft({ kind_said: "INCOME" })} onClose={vi.fn()} />);
  expect(await screen.findByText("You pressed Add expense, but this sounds like income. Which is it?")).toBeInTheDocument();
  await userEvent.click(screen.getAllByRole("button", { name: "Income" })[0]);
  expect(screen.queryByText(/Which is it/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save income" })).toBeInTheDocument();
});

test("counts down when it is too soon, and never records in between", async () => {
  fakeApi(answers());
  voiceTurn.used();
  show(<AddMoney />);
  fireEvent.click(await screen.findByRole("button", { name: "Speak an expense" }));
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
  fakeApi(answers({ "POST /voice/transactions": down }));
  show(<AddMoney />);
  await speak();
  expect(await screen.findByRole("alert")).toHaveTextContent("Speech is not available right now");
  expect(screen.getByRole("button", { name: /Ready in/ })).toBeDisabled();
  await userEvent.click(screen.getByRole("button", { name: "Type instead" }));
  expect(await screen.findByLabelText("Amount (₹)")).toHaveValue(null);
});

test("explains a microphone that the browser blocks", async () => {
  recorder.record.mockRejectedValue(new DOMException("no", "NotAllowedError"));
  fakeApi(answers());
  show(<AddMoney />);
  await userEvent.click(await screen.findByRole("button", { name: "Speak a transfer" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("The browser may not use the microphone");
});

test("closing turns the microphone off", async () => {
  const sent = fakeApi(answers());
  show(<AddMoney />);
  await userEvent.click(await screen.findByRole("button", { name: "Speak an expense" }));
  await screen.findByText("Listening");
  fireEvent.click(screen.getByText("Close"));
  expect(cancel).toHaveBeenCalled();
  expect(sent.some((item) => item.call === "POST /voice/transactions")).toBe(false);
});

test("stops by itself after 30 seconds", async () => {
  const sent = fakeApi(answers());
  show(<AddMoney />);
  const button = await screen.findByRole("button", { name: "Speak an expense" });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  fireEvent.click(button);
  await act(() => vi.advanceTimersByTimeAsync(100)); // the microphone turns on
  await act(() => vi.advanceTimersByTimeAsync(24_000));
  expect(screen.getByText(/Stops by itself in/)).toBeInTheDocument();
  await act(() => vi.advanceTimersByTimeAsync(7_000));
  await waitFor(() => expect(sent.filter((item) => item.call === "POST /voice/transactions")).toHaveLength(1));
});

test.each([
  ["voice isn't set up", false, true],
  ["the browser can't record", true, false],
])("hides the microphones when %s", async (_, enabled, canRecord) => {
  recorder.canRecord.mockReturnValue(canRecord);
  const sent = fakeApi(answers({ "GET /voice": { enabled, max_seconds: 30, sent_to: ["NVIDIA", "Groq"] } }));
  show(<AddMoney />);
  await waitFor(() => expect(sent).toHaveLength(1));
  await act(async () => {});
  expect(screen.queryByRole("button", { name: /Speak/ })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add expense" })).toBeInTheDocument();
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
