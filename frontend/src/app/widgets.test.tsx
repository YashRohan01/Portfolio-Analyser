import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setAccessToken } from "../api/client";
import * as recorder from "../lib/recorder";
import { fakeApi } from "../test/render";
import { phone } from "./phone";
import { widgetPageAt } from "./widgetPages";

vi.mock("./phone", () => ({
  isApp: true,
  phone: { renew: vi.fn(), closeSheet: vi.fn(), refreshWidgets: vi.fn(), widget: vi.fn(), saveWidget: vi.fn() },
}));
vi.mock("../lib/recorder");

const ACCOUNT = {
  id: "acc1",
  type: "SAVINGS",
  name: "HDFC",
  bank: null,
  last4: null,
  color: "#3E63DD",
  closed_on: null,
  balance: "10000.00",
  last_used: true,
};
const VOICE = { enabled: true, max_seconds: 30, investment_seconds: 60, sent_to: ["NVIDIA"] };
const API = {
  "GET /accounts": [ACCOUNT],
  "GET /categories": [],
  "GET /entries/payees": [],
  "GET /voice": VOICE,
  "POST /entries/check": [],
  "POST /entries": { id: "e1" },
};

const open = (address: string) => {
  const { pathname, search } = new URL(address, "https://localhost");
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {widgetPageAt({ pathname, search })}
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  setAccessToken(null);
  vi.mocked(phone.renew).mockResolvedValue({ access_token: "new" });
  vi.mocked(phone.saveWidget).mockResolvedValue();
  vi.mocked(phone.refreshWidgets).mockResolvedValue();
  vi.mocked(phone.closeSheet).mockResolvedValue();
  vi.mocked(recorder.record).mockResolvedValue({ stop: async () => new Blob(), cancel: () => undefined });
});
afterEach(() => vi.unstubAllGlobals());

test("other addresses are the app itself", () => {
  expect(widgetPageAt({ pathname: "/asha/accounts", search: "" })).toBeNull();
});

test("a typed expense is saved, the widgets are refreshed and the window closes", async () => {
  fakeApi(API);
  open("/quick-add?kind=EXPENSE");
  await userEvent.type(await screen.findByLabelText("Amount (₹)"), "450");
  await userEvent.click(screen.getByRole("button", { name: "Save expense" }));
  await vi.waitFor(() => expect(phone.closeSheet).toHaveBeenCalledWith({ message: "Transaction added" }));
  expect(phone.refreshWidgets).toHaveBeenCalled();
});

test("the microphone doesn't wait for the server once Kosh knows its settings", async () => {
  localStorage.setItem("kosh.voice", JSON.stringify(VOICE));
  let answer: (token: { access_token: string }) => void = () => undefined;
  vi.mocked(phone.renew).mockReturnValue(new Promise((resolve) => (answer = resolve)));
  fakeApi(API);
  open("/quick-add?kind=INCOME&speak");
  expect(await screen.findByText("Listening")).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Speak a transaction" })).toBeInTheDocument();
  answer({ access_token: "new" });
});

test("without voice on the server, the form opens instead", async () => {
  fakeApi({ ...API, "GET /voice": { ...VOICE, enabled: false } });
  open("/quick-add?kind=TRANSFER&speak");
  expect(await screen.findByRole("heading", { name: "Add transaction" })).toBeInTheDocument();
  expect(recorder.record).not.toHaveBeenCalled();
});

test("somebody who is logged out is sent to the app", async () => {
  vi.mocked(phone.renew).mockResolvedValue({ access_token: null });
  fakeApi(API);
  open("/quick-add?kind=EXPENSE");
  await userEvent.click(await screen.findByRole("button", { name: "Open Kosh" }));
  expect(phone.closeSheet).toHaveBeenCalledWith({ open_app: true });
});

test("a widget is set up with figures in the order they are ticked", async () => {
  vi.mocked(phone.widget).mockResolvedValue({
    setup: null,
    accounts: [
      { id: "a", name: "HDFC" },
      { id: "b", name: "Cash" },
    ],
  });
  open("/widget-setup");
  await userEvent.click(await screen.findByRole("checkbox", { name: "Spent this month" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Wealth" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Hide amounts until I tap them" }));
  await userEvent.click(screen.getByRole("button", { name: "Type an expense" }));
  await userEvent.click(screen.getByRole("combobox", { name: "Accounts to add up" }));
  await userEvent.click(screen.getByRole("option", { name: "Cash" }));
  await userEvent.click(screen.getByRole("button", { name: "Save widget" }));
  expect(phone.saveWidget).toHaveBeenCalledWith({
    figures: ["TODAY", "BALANCES", "WEALTH"],
    account_ids: ["b"],
    button: "TYPE",
    hides_amounts: true,
  });
});

test("a widget needs a figure, and has six at most", async () => {
  vi.mocked(phone.widget).mockResolvedValue({
    setup: { figures: [], account_ids: [], button: "NONE", hides_amounts: false },
    accounts: [],
  });
  open("/widget-setup");
  expect(await screen.findByText("Choose at least one figure")).toBeInTheDocument();
  const boxes = screen.getAllByRole("checkbox").slice(0, 7);
  for (const box of boxes.slice(0, 6)) await userEvent.click(box);
  expect(boxes[6]).toBeDisabled();
});

test("nothing is asked of the server before the phone has given the login", async () => {
  fakeApi(API);
  const asked = vi.fn();
  const answer = fetch;
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    asked(new Headers(init.headers).get("Authorization"));
    return answer(url, init);
  });
  open("/quick-add?kind=EXPENSE");
  await screen.findByLabelText("Amount (₹)");
  expect(asked).toHaveBeenCalled();
  expect(asked.mock.calls.flat()).toEqual(asked.mock.calls.map(() => "Bearer new"));
});
