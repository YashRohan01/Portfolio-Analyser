import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { fakeApi, show } from "../test/render";
import { SipForm } from "./SipForm";

const FUND = {
  scheme_code: 100,
  scheme_name: "Alpha Fund",
  fund_house: "A",
  category: "C",
  latest_nav: "30",
  latest_nav_date: "2024-01-31",
};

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

const PREVIEW = {
  frequency: "Every 2 weeks",
  first_nav_date: "2020-01-01",
  warning: null,
  dates: [planned(0, "2021-01-05"), planned(1, "2021-01-19"), planned(2, "2021-02-02")],
};

afterEach(() => vi.unstubAllGlobals());

async function reachDates(answers = {}) {
  const sent = fakeApi({
    "GET /mf/search": [FUND],
    "POST /sips/preview": PREVIEW,
    "GET /transactions/nav": { nav: "20", nav_date: "2021-02-08" },
    "POST /sips": { id: 7 },
    ...answers,
  });
  const closed = vi.fn();
  show(<SipForm onClose={closed} />);
  await userEvent.type(screen.getByLabelText("Fund"), "alpha");
  await userEvent.click(await screen.findByText("Alpha Fund"));
  await userEvent.type(screen.getByLabelText("Amount each time (₹)"), "1000");
  fireEvent.change(screen.getByLabelText("First purchase"), { target: { value: "2021-01-05" } });
  await userEvent.selectOptions(screen.getByLabelText("Number"), "2");
  await userEvent.selectOptions(screen.getByLabelText("Period"), "weeks");
  await userEvent.click(screen.getByRole("button", { name: "Show purchase dates" }));
  return { sent, closed };
}

test("frequency is a number and a period, with no bi-weekly choice", () => {
  fakeApi({});
  show(<SipForm onClose={vi.fn()} />);
  const options = within(screen.getByLabelText("Period")).getAllByRole("option");
  expect(options.map((option) => option.textContent)).toEqual(["day", "week", "month", "year"]);
});

test("shows every date, lets each be switched off or moved, and only then creates the SIP", async () => {
  const { sent, closed } = await reachDates();
  expect(await screen.findByText("3 of 3 dates selected.")).toBeInTheDocument();
  expect(sent.find((item) => item.call === "POST /sips/preview")?.body).toMatchObject({
    interval_count: 2,
    interval_unit: "WEEK",
    end_date: null,
  });
  expect(sent.some((item) => item.call === "POST /sips")).toBe(false);

  await userEvent.click(screen.getByLabelText("Buy on 19 Jan 2021"));
  expect(screen.getByText("2 of 3 dates selected.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Date of purchase 3"), { target: { value: "2021-02-06" } });
  expect(await screen.findByText("NAV of 8 Feb 2021")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(sent.find((item) => item.call === "POST /sips")?.body.dates).toEqual([
    { sequence: 0, date: "2021-01-05", selected: true },
    { sequence: 1, date: "2021-01-19", selected: false },
    { sequence: 2, date: "2021-02-06", selected: true },
  ]);
});

test("warns about a repeated date and needs at least one date", async () => {
  await reachDates();
  fireEvent.change(await screen.findByLabelText("Date of purchase 3"), { target: { value: "2021-01-19" } });
  expect(screen.getAllByText("Same date twice. Change one of them.")).toHaveLength(2);
  await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
  expect(screen.getByRole("button", { name: "Create SIP" })).toBeDisabled();
});

test("a refused SIP keeps the edited dates on screen", async () => {
  const { closed } = await reachDates({
    "POST /sips": () => new Response(JSON.stringify({ detail: "Two purchases share a date" }), { status: 422 }),
  });
  await userEvent.click(await screen.findByLabelText("Buy on 19 Jan 2021"));
  await userEvent.click(screen.getByRole("button", { name: "Create SIP" }));
  expect(await screen.findByText("Two purchases share a date")).toBeInTheDocument();
  expect(screen.getByText("2 of 3 dates selected.")).toBeInTheDocument();
  expect(closed).not.toHaveBeenCalled();
});
