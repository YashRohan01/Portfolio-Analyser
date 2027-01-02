import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Sip } from "../api/sips";
import { choose } from "../test/choose";
import { fakeApi, show } from "../test/render";
import { EditSip } from "./EditSip";
import { HOLD_TIME } from "./HoldButton";

const SIP: Sip = {
  id: "9",
  kind: "FUND",
  name: "Alpha Fund",
  scheme_code: 100,
  symbol: null,
  quantity: null,
  amount: "5000.00",
  warning: null,
  price_at: "CLOSE",
  price_time: null,
  entry_load: null,
  frequency: "Every month",
  interval_count: 1,
  interval_unit: "MONTH",
  repeat_on: "SAME_DAY",
  start_date: "2024-01-05",
  end_date: null,
  status: "ACTIVE",
  next_date: "2099-01-05", // a Monday
  posted_count: 2,
  scheduled_count: 12,
  skipped_count: 0,
  invested: "10000",
  units: "1000",
  value: "11000",
  account_id: null,
  account_name: null,
};

afterEach(() => vi.unstubAllGlobals());

function edit(sip: Partial<Sip> = {}, answers = {}) {
  const sent = fakeApi({ ...answers, "GET /accounts": [], "PATCH /sips/9": SIP, "DELETE /sips/9": null });
  const [closed, deleted] = [vi.fn(), vi.fn()];
  show(<EditSip sip={{ ...SIP, ...sip }} onClose={closed} onDeleted={deleted} />);
  const patched = () => sent.find((item) => item.call === "PATCH /sips/9")?.body;
  return { sent, closed, deleted, patched };
}

/** A change to the payment itself is shown beside the old one first. */
const saveChanges = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  const confirm = screen.queryByRole("button", { name: "Confirm" });
  if (confirm) await userEvent.click(confirm);
};

test("a new amount leaves the schedule alone", async () => {
  const { patched, closed } = edit();
  const amount = screen.getByLabelText("Amount each time (₹)");
  await userEvent.clear(amount);
  await userEvent.type(amount, "6000");
  await saveChanges();
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(patched()).toEqual({ amount: "6000" });
});

test("a monthly SIP can become one on every second Wednesday", async () => {
  const { patched } = edit();
  await userEvent.click(screen.getByLabelText("Recurrence"));
  expect(screen.queryByLabelText("Ends")).not.toBeInTheDocument(); // the end has its own field
  await choose(screen.getByLabelText("Repeat"), "Repeat weekly");
  fireEvent.change(screen.getByLabelText("Every how many weeks"), { target: { value: "2" } });
  await choose(screen.getByLabelText("Day of the week"), "Wednesday");
  await userEvent.click(screen.getByRole("button", { name: "Set recurrence" }));
  expect(screen.getByLabelText("Recurrence")).toHaveTextContent("Every 2 weeks on Wednesday");
  expect(screen.getByText("The next purchase is then on Wed, 7 Jan 2099")).toBeInTheDocument();
  expect(screen.getByText(/Upcoming purchases are planned again/)).toBeInTheDocument();
  await saveChanges();
  await waitFor(() =>
    expect(patched()).toEqual({
      amount: "5000",
      schedule: { next_date: "2099-01-07", interval_count: 2, interval_unit: "WEEK", repeat_on: "SAME_DAY" },
    }),
  );
});

test("the next purchase can be moved", async () => {
  const { patched } = edit();
  fireEvent.change(screen.getByLabelText("Next purchase"), { target: { value: "2099-01-20" } });
  await saveChanges();
  await waitFor(() =>
    expect(patched()?.schedule).toEqual({ next_date: "2099-01-20", interval_count: 1, interval_unit: "MONTH", repeat_on: "SAME_DAY" }),
  );
});

test("looking at the recurrence without changing it changes nothing", async () => {
  const { patched } = edit({ interval_unit: "WEEK", frequency: "Every week on Monday" });
  await userEvent.click(screen.getByLabelText("Recurrence"));
  await userEvent.click(screen.getByRole("button", { name: "Set recurrence" }));
  await saveChanges();
  await waitFor(() => expect(patched()).toEqual({ amount: "5000" }));
});

const endOn = (value: string) => fireEvent.change(screen.getByLabelText("End date"), { target: { value } });

test("an end in the past also deletes the purchases after it, unless they are to stay", async () => {
  const later = { "GET /sips/9/after": { count: 2, amount: "10000.00" } };
  const { sent, patched } = edit({}, later);
  endOn("2024-02-10");
  const box = await screen.findByRole("checkbox", { name: "Also delete the 2 purchases after 10 Feb 2024, ₹10,000 in all" });
  expect(box).toBeChecked();
  expect(sent.find((item) => item.call === "GET /sips/9/after")?.url).toContain("day=2024-02-10");
  await userEvent.click(box);
  await saveChanges();
  await waitFor(() => expect(patched()).toEqual({ amount: "5000", end_date: "2024-02-10", remove_later: false }));
});

test("an end to come asks nothing", async () => {
  const { sent, patched } = edit();
  endOn("2099-06-01");
  await saveChanges();
  await waitFor(() => expect(patched()).toEqual({ amount: "5000", end_date: "2099-06-01" }));
  expect(sent.some((item) => item.call === "GET /sips/9/after")).toBe(false);
});

async function hold() {
  const button = screen.getByRole("button", { name: /Hold to delete SIP|Keep holding/, hidden: true });
  fireEvent.pointerDown(button, { button: 0 });
  await new Promise((done) => setTimeout(done, HOLD_TIME + 100));
  fireEvent.pointerUp(button);
}

const deletion = (sent: ReturnType<typeof edit>["sent"]) => sent.find((item) => item.call === "DELETE /sips/9");

test("holding deletes the SIP with its purchases", async () => {
  const { sent, deleted } = edit();
  const button = screen.getByRole("button", { name: "Hold to delete SIP", hidden: true });
  fireEvent.pointerDown(button, { button: 0 });
  fireEvent.pointerUp(button);
  expect(screen.getByRole("radio", { name: /Delete them too/, hidden: true })).toBeChecked();
  expect(deletion(sent)).toBeUndefined(); // a tap is not enough
  await hold();
  await waitFor(() => expect(deleted).toHaveBeenCalled());
  expect(deletion(sent)?.url).toContain("with_transactions=true");
});

test("the purchases can be kept", async () => {
  const { sent, deleted } = edit();
  fireEvent.click(screen.getByRole("radio", { name: "Keep them in my portfolio", hidden: true }));
  await hold();
  await waitFor(() => expect(deleted).toHaveBeenCalled());
  expect(deletion(sent)?.url).toContain("with_transactions=false");
});

test("a sale that needs the purchases can be opened from the message", async () => {
  const refused = {
    detail: "This would leave the sale on 14 Nov 2025 short. Delete that sale first, or keep the purchases.",
    in_the_way: { id: "t7", kind: "funds", on: "2025-11-14" },
  };
  fakeApi({ "GET /accounts": [], "DELETE /sips/9": () => new Response(JSON.stringify(refused), { status: 409 }) });
  show(<EditSip sip={SIP} onClose={vi.fn()} onDeleted={vi.fn()} />);
  await userEvent.click(screen.getByText("Delete this SIP"));
  expect(screen.getByText("Delete this SIP").closest("details")).toHaveClass("danger-zone");
  const button = screen.getByText("Hold to delete SIP").closest("button")!;
  fireEvent.pointerDown(button, { button: 0 });
  await new Promise((done) => setTimeout(done, HOLD_TIME + 50));
  const link = await screen.findByRole("link", { name: "Show that sale" });
  expect(link).toHaveAttribute("href", "/transactions?kind=funds&on=2025-11-14&show=t7");
});

test("the entry load can be set on a SIP that began before August 2009, and only there", async () => {
  const { patched, closed } = edit({ start_date: "2007-07-05" });
  const load = screen.getByLabelText("Entry load (%)");
  await userEvent.clear(load);
  await userEvent.type(load, "2.25");
  await saveChanges();
  await waitFor(() => expect(closed).toHaveBeenCalled());
  expect(patched()).toEqual({ amount: "5000", entry_load: "2.25" });
});

test("a newer SIP has no entry load to set", () => {
  edit();
  expect(screen.queryByLabelText("Entry load (%)")).not.toBeInTheDocument();
});
