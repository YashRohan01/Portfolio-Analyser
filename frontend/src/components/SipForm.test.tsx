import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { PlannedDate } from "../api/sips";
import type { TradeTotals } from "../api/trades";
import { fakeApi, show } from "../test/render";
import { AddTransaction } from "./AddTransaction";
import { SipForm } from "./SipForm";
import { Toasts } from "./Toasts";
import { choose, offered } from "../test/choose";

const FUND = {
  scheme_code: 100,
  scheme_name: "Alpha Fund",
  fund_house: "A",
  category: "C",
  latest_nav: "30",
  latest_nav_date: "2024-01-31",
};

const planned = (sequence: number, date: string): PlannedDate => ({
  sequence,
  date,
  selected: true,
  is_past: true,
  note: null,
  nav: "10",
  nav_date: date,
  units: "100",
});

const PREVIEW = {
  frequency: "Every 2 weeks",
  first_nav_date: "2020-01-01",
  warning: null,
  total: 3,
  selected: 3,
  selected_past: 3,
  past_amount: "3000",
  past_invested: "2999.85",
  quantity: null,
  last_date: "2021-02-02",
  before: null,
  after: null,
  first: planned(0, "2021-01-05"),
  next_date: null as string | null,
  last_past_date: "2021-02-02" as string | null,
  items: [planned(2, "2021-02-02"), planned(1, "2021-01-19"), planned(0, "2021-01-05")],
};

const TOTALS: TradeTotals = { invested: "2999.85", units: "299.985", sold: "0", with_earlier: false, trades: [], problem: null };

afterEach(() => vi.unstubAllGlobals());

async function reachDates(answers = {}) {
  const sent = fakeApi({
    "GET /mf/search": { total: 1, items: [FUND] },
    "POST /sips/preview": PREVIEW,
    "GET /transactions/nav": { nav: "20", nav_date: "2021-02-08" },
    "POST /sips/totals": TOTALS,
    "POST /sips": { id: "7" },
    ...answers,
  });
  const closed = vi.fn();
  show(
    <>
      <SipForm onClose={closed} />
      <Toasts />
    </>,
  );
  await userEvent.type(screen.getByLabelText("Fund"), "alpha");
  await userEvent.click(await screen.findByText("Alpha Fund"));
  await userEvent.type(screen.getByLabelText("Amount each time (₹)"), "1000");
  fireEvent.change(screen.getByLabelText("First purchase"), { target: { value: "2021-01-05" } });
  await userEvent.click(screen.getByLabelText("Recurrence"));
  await choose(screen.getByLabelText("Repeat"), "Repeat weekly");
  fireEvent.change(screen.getByLabelText("Every how many weeks"), { target: { value: "2" } });
  await userEvent.click(screen.getByRole("button", { name: "Set recurrence" }));
  expect(screen.getByLabelText("Recurrence")).toHaveTextContent("Every 2 weeks on Tuesday, forever");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  return { sent, closed };
}

test("the recurrence offers the weekday of the first purchase, and has no bi-weekly choice", async () => {
  const sent = fakeApi({ "POST /sips/preview": PREVIEW });
  show(<SipForm start={{ fund: FUND, amount: "500", date: "2025-02-28", nav: null, units: null, account_id: null }} onClose={vi.fn()} />);
  await userEvent.click(screen.getByLabelText("Recurrence"));
  expect(await offered(screen.getByLabelText("Repeat"))).toEqual(["Repeat daily", "Repeat weekly", "Repeat monthly", "Repeat yearly"]);
  expect(screen.getByLabelText("on the same day each month")).toBeChecked();
  expect(screen.getByLabelText("on every last Friday")).toBeInTheDocument();
  await userEvent.click(screen.getByLabelText("on every fourth Friday"));
  await choose(screen.getByLabelText("Ends"), "After a number of purchases");
  await userEvent.click(screen.getByRole("button", { name: "Set recurrence" }));
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /sips/preview")?.body).toMatchObject({
      interval_unit: "MONTH",
      interval_count: 1,
      repeat_on: "SAME_WEEKDAY",
      installment_count: 12,
    }),
  );
});

test("cancelling the recurrence keeps the old one", async () => {
  fakeApi({});
  show(<SipForm onClose={vi.fn()} />);
  await userEvent.click(screen.getByLabelText("Recurrence"));
  await choose(screen.getByLabelText("Repeat"), "Repeat daily");
  await userEvent.click(within(screen.getByRole("dialog", { name: "Set recurrence" })).getByRole("button", { name: "Close" }));
  expect(screen.getByLabelText("Recurrence")).toHaveTextContent("Every month, forever");
});

test("shows every date, lets each be skipped or moved, and only then creates the SIP", async () => {
  const { sent, closed } = await reachDates();
  expect(await screen.findByText("3 of 3 past purchases included.")).toBeInTheDocument();
  expect(sent.find((item) => item.call === "POST /sips/preview")?.body).toMatchObject({
    interval_count: 2,
    interval_unit: "WEEK",
    repeat_on: "SAME_DAY",
    end_date: null,
  });
  expect(sent.some((item) => item.call === "POST /sips")).toBe(false);

  await userEvent.click(screen.getByRole("button", { name: "Skip 19 Jan 2021" }));
  expect(screen.getByText("2 of 3 past purchases included.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Date of purchase 3"), { target: { value: "2021-02-06" } });
  expect(await screen.findByText("Price of 8 February 21")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(sent.find((item) => item.call === "POST /sips")?.body).toMatchObject({
    added: [],
    changed: [
      { sequence: 1, date: "2021-01-19", selected: false },
      { sequence: 2, date: "2021-02-06", selected: true },
    ],
  });
});

test("amount, price and units of one purchase can be typed", async () => {
  const { sent } = await reachDates();
  const type = async (label: string, value: string) => {
    const box = await screen.findByLabelText(label);
    await userEvent.clear(box);
    await userEvent.type(box, `${value}{Enter}`);
  };
  await type("Amount of purchase 1", "2000");
  expect(screen.getByLabelText("Units of purchase 1")).toHaveValue("199.99");
  await type("Price of purchase 1", "8");
  expect(screen.getByLabelText("Units of purchase 1")).toHaveValue("249.988");
  expect(screen.getByText("Your own price")).toBeInTheDocument();
  await type("Units of purchase 2", "99.5");
  expect(sent.some((item) => item.call === "POST /sips")).toBe(false); // Enter in a box doesn't send the form

  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /sips")?.body.changed).toEqual([
      { sequence: 0, date: "2021-01-05", selected: true, amount: "2000", nav: "8" },
      { sequence: 1, date: "2021-01-19", selected: true, units: "99.5" },
    ]),
  );
});

test("several purchases change together", async () => {
  const { sent } = await reachDates();
  await userEvent.click(await screen.findByLabelText("Select 5 Jan 2021"));
  expect(screen.queryByRole("group", { name: "Change selected purchases" })).not.toBeInTheDocument(); // one alone is changed in its row
  const shift = userEvent.setup();
  await shift.keyboard("{Shift>}");
  await shift.click(screen.getByLabelText("Select 2 Feb 2021"));
  await shift.keyboard("{/Shift}");
  expect(screen.getByText("3 selected")).toBeInTheDocument();
  await userEvent.click(screen.getByLabelText("Select 19 Jan 2021"));
  await userEvent.type(screen.getByLabelText("New amount (₹)"), "750{Enter}");
  await userEvent.type(screen.getByLabelText("New price (₹)"), "12.5");
  await userEvent.click(screen.getByRole("button", { name: "Set price" }));
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /sips")?.body.changed).toEqual([
      { sequence: 0, date: "2021-01-05", selected: true, amount: "750", nav: "12.5" },
      { sequence: 2, date: "2021-02-02", selected: true, amount: "750", nav: "12.5" },
    ]),
  );
});

test("warns about a repeated date and needs at least one purchase", async () => {
  await reachDates();
  fireEvent.change(await screen.findByLabelText("Date of purchase 3"), { target: { value: "2021-01-19" } });
  expect(screen.getAllByText("Same date twice. Change one of them.")).toHaveLength(2);
  await userEvent.click(screen.getByLabelText("Select all on this page"));
  await userEvent.click(screen.getByRole("button", { name: "Skip" }));
  expect(screen.getByRole("button", { name: "Create SIP" })).toHaveAccessibleDescription("Include at least one purchase");
});

test("a refused SIP keeps the edited dates on screen", async () => {
  const { closed } = await reachDates({
    "POST /sips": () => new Response(JSON.stringify({ detail: "Two purchases share a date" }), { status: 422 }),
  });
  await userEvent.click(await screen.findByRole("button", { name: "Skip 19 Jan 2021" }));
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  expect(await screen.findByText("Two purchases share a date")).toBeInTheDocument();
  expect(screen.getByText("2 of 3 past purchases included.")).toBeInTheDocument();
  expect(closed).not.toHaveBeenCalled();
});

async function openGap(name: string, date: string) {
  await userEvent.click(await screen.findByRole("button", { name }));
  const dialog = screen.getByRole("dialog", { name: "Add a purchase" });
  fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: date } });
  return dialog;
}

test("a purchase can be put between two others, which stay as they are", async () => {
  const { sent } = await reachDates();
  const dialog = await openGap("Add a purchase after 5 Jan 2021", "2021-01-12");
  await userEvent.click(within(dialog).getByRole("button", { name: "Add purchase" }));
  expect(screen.queryByRole("dialog", { name: "Add a purchase" })).not.toBeInTheDocument();
  expect(screen.getByText("4 of 4 past purchases included.")).toBeInTheDocument();
  const dates = screen.getAllByLabelText(/^Date of purchase/).map((box) => (box as HTMLInputElement).value);
  expect(dates).toEqual(["2021-02-02", "2021-01-19", "2021-01-12", "2021-01-05"]);
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /sips")?.body).toMatchObject({ changed: [], added: [{ date: "2021-01-12" }] }),
  );
});

test("a date outside the gap is refused, unless it is older or newer than all", async () => {
  await reachDates();
  const dialog = await openGap("Add a purchase after 5 Jan 2021", "2021-01-25");
  fireEvent.blur(within(dialog).getByLabelText("Date"));
  expect(within(dialog).getByRole("alert")).toHaveTextContent(/belongs elsewhere in the list/);
  expect(within(dialog).getByRole("button", { name: "Add purchase" })).toHaveAttribute("aria-disabled", "true");

  fireEvent.change(within(dialog).getByLabelText("Date"), { target: { value: "2020-12-01" } });
  expect(within(dialog).getByText(/older than every other purchase/)).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Add as the first purchase" }));
  expect((screen.getAllByLabelText(/^Date of purchase/).at(-1) as HTMLInputElement).value).toBe("2020-12-01");
});

test("the newest purchase is only put on top after a question", async () => {
  await reachDates();
  const dialog = await openGap("Add a purchase after 5 Jan 2021", "2021-03-01");
  await userEvent.click(within(dialog).getByRole("button", { name: "Add purchase" }));
  expect(screen.getByText("3 of 3 past purchases included.")).toBeInTheDocument();
  await userEvent.click(await screen.findByRole("button", { name: "Add as the latest" }));
  expect(await screen.findByText("4 of 4 past purchases included.")).toBeInTheDocument();
  expect((screen.getAllByLabelText(/^Date of purchase/)[0] as HTMLInputElement).value).toBe("2021-03-01");
});

test("an added purchase can be removed again", async () => {
  await reachDates();
  const dialog = await openGap("Add a purchase after 5 Jan 2021", "2021-01-12");
  await userEvent.click(within(dialog).getByRole("button", { name: "Add purchase" }));
  await userEvent.click(screen.getByRole("button", { name: "Remove 12 Jan 2021" }));
  expect(screen.getByText("3 of 3 past purchases included.")).toBeInTheDocument();
});

test("a stock can be bought regularly too, in whole shares", async () => {
  const sent = fakeApi({
    "GET /stocks/search": [{ symbol: "NIFTYBEES.NS", name: "Nippon Nifty BeES", exchange: "NSE", kind: "ETF", sector: null }],
    "POST /sips/preview": { ...PREVIEW, items: [{ ...planned(0, "2021-01-05"), nav: "300" }] },
    "GET /stocks/quote": { price: "450", price_date: "2021-01-08", price_at: "OPEN" },
    "POST /sips": { id: "7" },
  });
  show(<SipForm onClose={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Stock or ETF" }));
  await userEvent.type(screen.getByLabelText("Stock or ETF"), "nifty");
  await userEvent.click(await screen.findByText("Nippon Nifty BeES"));
  await userEvent.type(screen.getByLabelText("Amount each time (₹)"), "1000");
  fireEvent.change(screen.getByLabelText("First purchase"), { target: { value: "2021-01-05" } });
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByLabelText("Units of purchase 1")).toHaveValue("3");
  expect(screen.getByText(/Only whole units are bought/)).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Date of purchase 1"), { target: { value: "2021-01-08" } });
  await waitFor(() => expect(screen.getByLabelText("Units of purchase 1")).toHaveValue("2"));
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  const saved = () => sent.find((item) => item.call === "POST /sips");
  await waitFor(() => expect(saved()).toBeDefined());
  const body = saved()!.body as Record<string, unknown>;
  expect(body.symbol).toBe("NIFTYBEES.NS");
  expect(body).not.toHaveProperty("scheme_code");
  expect(body).toMatchObject({ price_at: "OPEN", price_time: null });
});

test("a SIP can buy the same quantity each time", async () => {
  const sent = fakeApi({
    "POST /sips/preview": {
      ...PREVIEW,
      quantity: "50.000000",
      past_amount: "1500.00",
      past_invested: "1500.00",
      items: PREVIEW.items.map((item) => ({ ...item, units: "50" })),
    },
    "POST /sips": { id: "7" },
  });
  show(<SipForm start={{ fund: FUND, amount: "", date: "2021-01-05", nav: null, units: null, account_id: null }} onClose={vi.fn()} />);
  await choose(screen.getByLabelText("Each purchase is for"), "Fixed quantity");
  await userEvent.type(screen.getByLabelText("Units each time"), "50");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByLabelText("Amount of purchase 1")).toHaveValue("500.03"); // with stamp duty
  expect(screen.getByText(/add ₹1,500.00 to your portfolio now/)).toBeInTheDocument();
  const price = screen.getByLabelText("Price of purchase 1");
  await userEvent.clear(price);
  await userEvent.type(price, "12{Enter}");
  expect(screen.getByLabelText("Units of purchase 1")).toHaveValue("50"); // the quantity stays, the cost follows
  expect(screen.getByLabelText("Amount of purchase 1")).toHaveValue("600.03");
  expect(screen.getByText(/add ₹1,600.00 to your portfolio now/)).toBeInTheDocument();
  await userEvent.click(screen.getByLabelText("Select 19 Jan 2021"));
  await userEvent.click(screen.getByLabelText("Select 2 Feb 2021"));
  await userEvent.type(screen.getByLabelText("New quantity"), "60{Enter}");
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  const saved = () => sent.find((item) => item.call === "POST /sips");
  await waitFor(() => expect(saved()?.body).toMatchObject({ amount: null, quantity: "50" }));
  expect(saved()!.body.changed).toEqual([
    { sequence: 0, date: "2021-01-05", selected: true, nav: "12" },
    { sequence: 1, date: "2021-01-19", selected: true, units: "60" },
    { sequence: 2, date: "2021-02-02", selected: true, units: "60" },
  ]);
});

test("the SIP box moves between a transaction and a SIP, and nothing typed is lost", async () => {
  fakeApi({ "GET /stocks/quote": { price: "28", price_date: "2026-02-02", price_at: "OPEN" } });
  show(<AddTransaction stock={{ symbol: "TATSILV.NS", name: "Tata Silver ETF" }} />);
  await userEvent.click(screen.getByRole("button", { name: "Add transaction" }));
  await userEvent.type(screen.getByLabelText("Shares"), "2.5");
  await userEvent.type(screen.getByLabelText("Charges (₹), optional"), "20");
  await userEvent.click(screen.getByRole("checkbox", { name: /Make this a recurring SIP/ }));
  expect(screen.getByRole("dialog", { name: "Set up a SIP" })).toBeInTheDocument();
  expect(screen.getByLabelText("Each purchase is for")).toHaveTextContent("Fixed quantity");
  expect(screen.getByLabelText("Units each time")).toHaveValue("2.5");
  expect(screen.getByText("Buys 3, because only whole units can be bought")).toBeInTheDocument();
  expect(screen.getByLabelText("Stock or ETF")).toHaveValue("Tata Silver ETF");
  await userEvent.click(screen.getByRole("checkbox", { name: /Make this a recurring SIP/ }));
  expect(screen.getByLabelText("Shares")).toHaveValue("2.5");
  expect(screen.getByLabelText("Charges (₹), optional")).toHaveValue("20");
});

test("a weekly SIP can buy on Mondays, whatever day was picked first", async () => {
  const sent = fakeApi({ "POST /sips/preview": PREVIEW, "POST /sips": { id: "7" } });
  // A Wednesday
  show(<SipForm start={{ fund: FUND, amount: "500", date: "2021-01-06", nav: "9", units: null, account_id: null }} onClose={vi.fn()} />);
  await userEvent.click(screen.getByLabelText("Recurrence"));
  await choose(screen.getByLabelText("Repeat"), "Repeat weekly");
  expect(screen.getByLabelText("Day of the week")).toHaveTextContent("Wednesday");
  await choose(screen.getByLabelText("Day of the week"), "Monday");
  await userEvent.click(screen.getByRole("button", { name: "Set recurrence" }));
  expect(screen.getByLabelText("Recurrence")).toHaveTextContent("Every week on Monday, forever");
  expect(screen.getByText("The first purchase is then on Mon, 11 Jan 2021")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByText("3 of 3 past purchases included.");
  expect(sent.find((item) => item.call === "POST /sips/preview")?.body).toMatchObject({ interval_unit: "WEEK", start_date: "2021-01-11" });
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  // The price typed for the Wednesday is not used for a Monday
  await waitFor(() => expect(sent.find((item) => item.call === "POST /sips")?.body.changed).toEqual([]));
});

test("an ETF can be bought at a custom time", async () => {
  const sent = fakeApi({ "POST /sips/preview": PREVIEW });
  const etf = { symbol: "NIFTYBEES.NS", name: "Nippon Nifty BeES" };
  show(<SipForm start={{ stock: etf, amount: "", date: "2021-01-05", nav: null, units: "2", account_id: null }} onClose={vi.fn()} />);
  expect(screen.getByLabelText("Price at")).toHaveTextContent("Opening price");
  await choose(screen.getByLabelText("Price at"), "Custom time");
  fireEvent.change(screen.getByLabelText("Time"), { target: { value: "10:20" } });
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText(/at the 10:20 am price/)).toBeInTheDocument();
  expect(sent.find((item) => item.call === "POST /sips/preview")?.body).toMatchObject({ price_at: "CUSTOM", price_time: "10:20" });
});

test("only past purchases are listed, and the next one is named", async () => {
  await reachDates({ "POST /sips/preview": { ...PREVIEW, selected: 29, next_date: "2099-02-16" } });
  expect(await screen.findByText(/The next purchase is on 16 February 99/)).toBeInTheDocument();
  expect(screen.getAllByLabelText(/^Date of purchase/)).toHaveLength(3);
});

test("a SIP that starts later has no dates to check and can be created", async () => {
  const first = { ...planned(0, "2099-02-16"), is_past: false, nav: null, nav_date: null, units: null };
  const later = {
    ...PREVIEW,
    total: 0,
    items: [],
    selected: 5,
    selected_past: 0,
    past_amount: "0",
    past_invested: "0",
    first,
    next_date: first.date,
  };
  const { closed } = await reachDates({ "POST /sips/preview": later });
  expect(await screen.findByText(/Nothing to check yet/)).toBeInTheDocument();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
});

test("a long list starts with the latest purchase, and a new one goes to its page", async () => {
  const day = (sequence: number) => planned(sequence, new Date(Date.UTC(2021, 0, 5 + 7 * sequence)).toISOString().slice(0, 10));
  const page = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, index) => day(from - index));
  const whole = {
    ...PREVIEW,
    total: 32,
    selected: 32,
    selected_past: 32,
    items: page(31, 2),
    last_past_date: day(31).date,
    before: day(1).date,
  };
  let calls = 0;
  await reachDates({
    "POST /sips/preview": () => (calls++ ? { ...whole, items: page(1, 0), before: null, after: day(2).date } : whole),
  });
  const values = () => screen.getAllByLabelText(/^Date of purchase/).map((box) => (box as HTMLInputElement).value);
  expect(await screen.findByLabelText("Date of purchase 32")).toHaveValue(day(31).date);
  await userEvent.click(screen.getByRole("button", { name: "Next" }));
  await screen.findByLabelText("Date of purchase 1");
  const older = await openGap("Add a purchase after 5 Jan 2021", "2020-12-01"); // before all of them
  await userEvent.click(within(older).getByRole("button", { name: "Add as the first purchase" }));
  expect(values()).toEqual([day(1).date, day(0).date, "2020-12-01"]);
  const newer = await openGap("Add a purchase after 5 Jan 2021", "2021-09-01"); // later than all of them
  await userEvent.click(within(newer).getByRole("button", { name: "Add purchase" }));
  await userEvent.click(await screen.findByRole("button", { name: "Add as the latest" }));
  expect(values().slice(0, 2)).toEqual(["2021-09-01", day(31).date]);
});

test("the last step shows what is invested and how many units there are", async () => {
  const { sent } = await reachDates({
    "POST /sips/totals": ({ changed }: { changed: unknown[] }) =>
      changed.length ? { ...TOTALS, invested: "1999.90", units: "199.99", with_earlier: true } : TOTALS,
  });
  const figure = (name: string) => screen.getByText(name).closest("div");
  await waitFor(() => expect(figure("Invested")).toHaveTextContent("₹2,999.85"));
  expect(figure("Units you have now")).toHaveTextContent("299.985");
  expect(screen.queryByText("Received from sales")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Skip 19 Jan 2021" }));
  await waitFor(() => expect(figure("Units you have now")).toHaveTextContent("199.99"));
  expect(figure("Units you have now")).toHaveTextContent("With what you already had");
  expect(sent.filter((item) => item.call === "POST /sips/totals").at(-1)?.body.changed).toEqual([
    { sequence: 1, date: "2021-01-19", selected: false },
  ]);
});

test("a sale is added to the same list, and moves to its date", async () => {
  const { sent } = await reachDates({
    "POST /sips/totals": ({ sales }: { sales: { amount?: string }[] }) => ({
      ...TOTALS,
      sold: sales.length ? "500" : "0",
      problem: Number(sales[0]?.amount) > 3000 ? "You only had 299.985 units then." : null,
      trades: sales.map(() => ({ nav: "10", nav_date: "2021-01-20", amount: "500", units: "50", note: null })),
    }),
    "POST /sips/preview/told": { changed: [], added: [], sales: [{ date: "2021-01-20", amount: null, units: null, after: 1 }], missed: [] },
  });
  await userEvent.click(await screen.findByRole("button", { name: "Add a sale" }));
  expect(screen.getByRole("button", { name: "Create SIP" })).toHaveAccessibleDescription(/Enter the amount or the units of the sale/);
  fireEvent.change(screen.getByLabelText("Date of sale 1"), { target: { value: "2021-01-20" } });
  await waitFor(() =>
    expect(screen.getAllByLabelText(/^Date of/).map((box) => (box as HTMLInputElement).value)).toEqual([
      "2021-02-02",
      "2021-01-20",
      "2021-01-19",
      "2021-01-05",
    ]),
  );
  const amount = screen.getByLabelText("Amount of the sale on 20 January 21");
  await userEvent.type(amount, "9000{Enter}");
  expect((await screen.findAllByText("You only had 299.985 units then."))[0]).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Create SIP" })).toHaveAttribute("aria-disabled", "true");
  await userEvent.clear(amount);
  await userEvent.type(amount, "500{Enter}");
  expect(await screen.findByText("Received from sales")).toBeInTheDocument();
  expect(screen.getByLabelText("Units of the sale on 20 January 21")).toHaveValue("50");
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /sips")?.body).toMatchObject({ sales: [{ date: "2021-01-20", amount: "500" }] }),
  );
});

test("an amount is never overspent, and typed units that would are refused", async () => {
  const etf = { symbol: "NIFTYBEES.NS", name: "Nippon Nifty BeES" };
  fakeApi({ "POST /sips/preview": { ...PREVIEW, items: [{ ...planned(0, "2021-01-05"), nav: "83.3667" }] } });
  show(<SipForm start={{ stock: etf, amount: "250.1", date: "2021-01-05", nav: null, units: null, account_id: null }} onClose={vi.fn()} />);
  await choose(screen.getByLabelText("Each purchase is for"), "Fixed amount");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  const units = await screen.findByLabelText("Units of purchase 1");
  expect(units).toHaveValue("2"); // three would cost 250.1001
  await userEvent.clear(units);
  await userEvent.type(units, "4{Enter}");
  expect(screen.getByText(/^Costs more than/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Create SIP" })).toHaveAccessibleDescription(/The units on 5 Jan 2021 cost more than/);
});

async function askForTime(answer: unknown) {
  const etf = { symbol: "NIFTYBEES.NS", name: "Nippon Nifty BeES" };
  const sent = fakeApi({ "POST /stocks/order-time": answer });
  show(<SipForm start={{ stock: etf, amount: "", date: "2021-01-05", nav: null, units: "2", account_id: null }} onClose={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Find the time from past orders" }));
  for (const day of [1, 2, 3]) {
    fireEvent.change(screen.getByLabelText(`Day ${day}`), { target: { value: `2021-01-0${day + 3}` } });
    await userEvent.type(screen.getByLabelText(`Price paid on day ${day} (₹)`), `10${day}`);
  }
  await userEvent.click(screen.getByRole("button", { name: "Find the time" }));
  return sent;
}

test("the time of past orders is found and used", async () => {
  const sent = await askForTime({ times: [{ time: "10:20:00", since: "10:15:00", until: "10:25:00", fits: 3 }], orders: [] });
  expect(await screen.findByText("Your orders run at about 10:20 am.")).toBeInTheDocument();
  expect(sent.find((item) => item.call === "POST /stocks/order-time")?.body).toMatchObject({
    symbol: "NIFTYBEES.NS",
    orders: [{ on: "2021-01-04", price: "101" }, { on: "2021-01-05" }, { on: "2021-01-06" }],
  });
  await userEvent.click(screen.getByRole("button", { name: "Use 10:20 am" }));
  expect(screen.queryByRole("dialog", { name: "Find your order time" })).not.toBeInTheDocument();
  expect(screen.getByLabelText("Price at")).toHaveTextContent("Custom time");
  expect(screen.getByLabelText("Time")).toHaveValue("10:20");
});

test("when no time matches, it says so and leaves it to the user", async () => {
  const orders = [{ on: "2021-01-04", price: "101", low: "102", high: "103", was_reached: false }];
  await askForTime({ times: [], orders });
  expect(await screen.findByText("No time matches.")).toBeInTheDocument();
  expect(screen.getByText(/4 Jan 2021: .*101.* is outside that day's prices/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Set it up manually" }));
  expect(screen.getByLabelText("Price at")).toHaveTextContent("Opening price");
});

async function typeThreePrices(answer: unknown) {
  const etf = { symbol: "NIFTYBEES.NS", name: "Nippon Nifty BeES" };
  const sent = fakeApi({
    "POST /sips/preview": ({ price_time }: { price_time?: string }) => ({
      ...PREVIEW,
      total: 4,
      items: [planned(3, "2021-02-16"), ...PREVIEW.items].map((item) => (price_time ? { ...item, nav: "20" } : item)),
    }),
    "POST /stocks/order-time": answer,
    "POST /sips": { id: 7 },
  });
  show(<SipForm start={{ stock: etf, amount: "", date: "2021-01-05", nav: null, units: "2", account_id: null }} onClose={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText(/Type the price you paid on 3 or more purchases/)).toBeInTheDocument();
  for (const place of [1, 2, 3]) {
    const box = screen.getByLabelText(`Price of purchase ${place}`);
    await userEvent.clear(box);
    await userEvent.type(box, `1${place}{Enter}`);
    if (place < 3) expect(sent.some((item) => item.call === "POST /stocks/order-time")).toBe(false);
  }
  return sent;
}

test("three typed prices suggest their time, which prices the other purchases", async () => {
  const sent = await typeThreePrices({
    times: [{ time: "10:20:00", since: "10:15:00", until: "10:25:00", fits: 3 }],
    orders: [{}, {}, {}],
  });
  expect(await screen.findByText("Your 3 prices match 10:15 am to 10:25 am.")).toBeInTheDocument();
  expect(sent.find((item) => item.call === "POST /stocks/order-time")?.body).toEqual({
    symbol: "NIFTYBEES.NS",
    orders: [
      { on: "2021-01-05", price: "11" },
      { on: "2021-01-19", price: "12" },
      { on: "2021-02-02", price: "13" },
    ],
    skip_unknown: true,
  });
  await userEvent.click(screen.getByRole("button", { name: "Use 10:20 am" }));
  expect(await screen.findByText("Your 3 prices match 10:20 am, the time you set.")).toBeInTheDocument();
  expect(screen.getByLabelText("Price of purchase 4")).toHaveValue("20");
  expect(screen.getByLabelText("Price of purchase 1")).toHaveValue("11"); // typed, so it stays
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /sips")?.body).toMatchObject({
      price_at: "CUSTOM",
      price_time: "10:20",
      changed: [{ nav: "11" }, { nav: "12" }, { nav: "13" }],
    }),
  );
});

test("typed prices that match no time say which one is impossible", async () => {
  const reached = { on: "2021-01-05", price: "11", low: "10", high: "12", was_reached: true };
  await typeThreePrices({ times: [], orders: [reached, reached, { ...reached, on: "2021-02-02", price: "13", was_reached: false }] });
  expect(await screen.findByText("No time matches your 3 prices,")).toBeInTheDocument();
  expect(screen.getByText(/was never paid on 2 Feb 2021/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Use \d/ })).not.toBeInTheDocument();
});

test("dates are written out", async () => {
  await reachDates();
  await screen.findByLabelText("Date of purchase 1");
  expect(screen.getByText("5 January 21")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Date of purchase 1"), { target: { value: "2020-12-28" } });
  expect(screen.getByText("28 December 20")).toBeInTheDocument();
  expect(screen.queryByText(/used out of/)).not.toBeInTheDocument(); // a fund uses all of it
});

test("whole shares show how much of the amount they use", async () => {
  const etf = { symbol: "NIFTYBEES.NS", name: "Nippon Nifty BeES" };
  const items = [
    { ...planned(0, "2021-01-05"), nav: "14" },
    { ...planned(1, "2021-01-19"), nav: "14.25" },
  ];
  fakeApi({ "POST /sips/preview": { ...PREVIEW, total: 2, items } });
  show(<SipForm start={{ stock: etf, amount: "150", date: "2021-01-05", nav: null, units: null, account_id: null }} onClose={vi.fn()} />);
  await choose(screen.getByLabelText("Each purchase is for"), "Fixed amount");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByText("(₹140 used out of ₹150)")).toBeInTheDocument();
  expect(screen.getByText("(₹142.50 used out of ₹150)")).toBeInTheDocument();
  const units = screen.getByLabelText("Units of purchase 1");
  await userEvent.clear(units);
  await userEvent.type(units, "9{Enter}");
  expect(screen.getByText("(₹126 used out of ₹150)")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Skip 5 Jan 2021" }));
  expect(screen.getAllByText(/used out of/)).toHaveLength(1);
});

test("what was invested after stamp duty is shown for each date and can be corrected", async () => {
  const { sent } = await reachDates();
  const invested = await screen.findByLabelText("Invested in purchase 1");
  expect(invested).toHaveValue("999.95");
  expect(screen.getByLabelText("Units of purchase 1")).toHaveValue("99.995");
  fireEvent.change(invested, { target: { value: "1001" } });
  fireEvent.blur(invested);
  expect(screen.getByText("More than you paid")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Create SIP" })).toHaveAttribute("aria-disabled", "true");
  fireEvent.change(invested, { target: { value: "999.5" } });
  fireEvent.blur(invested);
  expect(screen.getByLabelText("Units of purchase 1")).toHaveValue("99.95");
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /sips")?.body).toMatchObject({
      changed: [{ sequence: 0, date: "2021-01-05", invested: "999.5" }],
    }),
  );
});

test("the last step says what is invested after stamp duty, and follows what is typed", async () => {
  await reachDates({ "POST /sips/preview": { ...PREVIEW, past_invested: "2999.85" } });
  expect(await screen.findByText("₹999.95 of it is invested each time")).toBeInTheDocument();
  expect(screen.getByText(/add ₹2,999\.85 to your portfolio now, out of the ₹3,000\.00 you paid/)).toBeInTheDocument();
  const invested = screen.getByLabelText("Invested in purchase 1");
  await userEvent.clear(invested);
  await userEvent.type(invested, "999{Enter}");
  expect(screen.getByLabelText("Units of purchase 1")).toHaveValue("99.9");
  expect(screen.getByText(/add ₹2,998\.90 to your portfolio now, out of the ₹3,000\.00 you paid/)).toBeInTheDocument();
});

test("a fund's SIP from before August 2009 has an entry load, which makes its units dearer", async () => {
  const first = planned(0, "2009-06-10");
  const old = {
    ...PREVIEW,
    total: 1,
    items: [first],
    first,
    selected: 1,
    selected_past: 1,
    last_date: first.date,
    last_past_date: first.date,
  };
  const sent = fakeApi({ "POST /sips/preview": { ...old, past_amount: "1000", past_invested: "1000" }, "POST /sips": { id: "7" } });
  const fund = { ...FUND, category: "Equity Scheme - Mid Cap Fund" };
  show(<SipForm start={{ fund, amount: "1000", date: "2009-06-10", nav: null, units: null, account_id: null }} onClose={vi.fn()} />);
  expect(screen.getByLabelText("Entry load (%)")).toHaveValue("2.25");
  fireEvent.change(screen.getByLabelText("First purchase"), { target: { value: "2009-08-01" } });
  expect(screen.queryByLabelText("Entry load (%)")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("First purchase"), { target: { value: "2009-06-10" } });
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByLabelText("Units of purchase 1")).toHaveValue("97.8"); // 1,000 / 10.225
  expect(screen.queryByText(/stamp duty/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /sips")?.body).toMatchObject({ entry_load: "2.25" }));
});
