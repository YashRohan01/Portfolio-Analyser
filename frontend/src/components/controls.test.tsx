import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { glideFrames } from "../lib/glide";
import { toast, TOAST_LIFE } from "../lib/toasts";
import { fakeApi, show } from "../test/render";
import { FundPicker, type PickedFund } from "./FundPicker";
import { HOLD_TIME, HoldButton } from "./HoldButton";
import { Menu, placeMenu } from "./Menu";
import { Handoff } from "./Skeleton";
import { Toasts } from "./Toasts";

afterEach(() => vi.unstubAllGlobals());

describe("hold to confirm", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const pass = (time: number) => act(() => void vi.advanceTimersByTime(time));

  test("a short press does nothing and says to keep holding", () => {
    const confirm = vi.fn();
    render(<HoldButton onConfirm={confirm}>Delete</HoldButton>);
    const button = screen.getByRole("button");
    fireEvent.pointerDown(button, { button: 0 });
    pass(HOLD_TIME - 100);
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    pass(HOLD_TIME);
    expect(confirm).not.toHaveBeenCalled();
    expect(button).toHaveTextContent("Keep holding");
  });

  test("a full press confirms once, with the pointer or a key", () => {
    const confirm = vi.fn();
    render(<HoldButton onConfirm={confirm}>Delete</HoldButton>);
    const button = screen.getByRole("button");
    fireEvent.pointerDown(button, { button: 0 });
    pass(HOLD_TIME);
    fireEvent.pointerUp(button);
    fireEvent.click(button);
    expect(confirm).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(button, { key: "Enter" });
    fireEvent.keyDown(button, { key: "Enter", repeat: true });
    pass(HOLD_TIME);
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  test("a screen reader's click is asked for a second time", () => {
    const confirm = vi.fn();
    render(<HoldButton onConfirm={confirm}>Delete</HoldButton>);
    fireEvent.click(screen.getByRole("button"));
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByRole("button")).toHaveTextContent("Press again to confirm");
    fireEvent.click(screen.getByRole("button"));
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  test("messages leave after four seconds, wait under the pointer, and close at once with the cross", () => {
    render(<Toasts />);
    act(() => toast("SIP created"));
    pass(TOAST_LIFE - 1);
    expect(screen.getByText("SIP created")).toBeInTheDocument();
    pass(1);
    expect(screen.queryByText("SIP created")).not.toBeInTheDocument();

    act(() => toast("Transaction added"));
    fireEvent.pointerEnter(screen.getByText("Transaction added").parentElement!);
    pass(TOAST_LIFE * 2);
    fireEvent.click(screen.getByRole("button", { name: "Close message" }));
    expect(screen.queryByText("Transaction added")).not.toBeInTheDocument();
  });

  test("the outline and the page cross over, then the outline is gone", () => {
    const outline = { name: "funds", first: { rows: 2 }, measure: (rows: string[]) => ({ rows: rows.length }), make: () => ["Sample"] };
    const queries = new QueryClient();
    const view = (data?: string[]) => (
      <QueryClientProvider client={queries}>
        <Handoff data={data} outline={outline} what="funds">
          {(rows) => <p>{rows.join()}</p>}
        </Handoff>
      </QueryClientProvider>
    );
    const { rerender } = render(view());
    expect(screen.getByRole("status")).toHaveTextContent("Loading funds…");
    expect(screen.getByText("Sample", { ignore: false }).closest(".ghost")).toHaveAttribute("aria-hidden", "true");
    rerender(view(["Page"]));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.getByText("Page").closest(".ghost")).toBeNull();
    expect(screen.getByText("Sample", { ignore: false }).closest(".ghost")).toHaveClass("leaving");
    pass(300);
    expect(screen.queryByText("Sample", { ignore: false })).not.toBeInTheDocument();
  });
});

test("the menu opens with the keyboard, runs an action and gives the focus back", async () => {
  const edit = vi.fn();
  render(
    <Menu
      label="Actions"
      items={[
        { label: "Edit", icon: Pencil, onSelect: edit },
        { label: "Hold to delete", icon: Trash2, onSelect: vi.fn(), hold: true },
      ]}
    />,
  );
  const button = screen.getByRole("button", { name: "Actions" });
  await userEvent.click(button);
  expect(screen.getByRole("menuitem", { name: "Edit" })).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  expect(screen.getByRole("menuitem", { name: "Hold to delete" })).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(button).toHaveFocus();
  await userEvent.click(button);
  await userEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
  expect(edit).toHaveBeenCalledTimes(1);
});

test("the menu grows out of its button, and opens upwards at the bottom of the screen", () => {
  const button = (top: number) => ({ left: 900, right: 936, top, bottom: top + 36, width: 36 }) as DOMRect;
  const size = { width: 180, height: 120 };
  const screenSize = { width: 1000, height: 800 };
  expect(placeMenu(button(100), size, screenSize)).toEqual({ left: 756, top: 142, origin: "162px -6px" });
  expect(placeMenu(button(740), size, screenSize)).toEqual({ left: 756, top: 614, origin: "162px 126px" });
});

test("the front edge of the pill leads and the back edge catches up", () => {
  const from = { left: 0, right: 200, top: 0, bottom: 0 };
  const to = { left: 200, right: 0, top: 0, bottom: 0 };
  const frames = glideFrames(from, to);
  const early = frames[3];
  expect(200 - early.right).toBeGreaterThan(100); // the right edge is on its way
  expect(early.left).toBe(0); // the left edge has not moved yet
  expect(frames[0]).toEqual(from);
  expect(frames.at(-1)).toEqual(to);
  const back = glideFrames(to, from)[3];
  expect(back.left).toBeLessThan(100);
  expect(back.right).toBe(0);
});

const fund = (code: number, name: string, extra = {}) => ({
  scheme_code: code,
  scheme_name: name,
  latest_nav: "30",
  latest_nav_date: "2024-01-31",
  plan_is_worked_out: false,
  ...extra,
});

test("the fund list waits for a pause in typing, tells plans apart and opens with its button", async () => {
  const sent = fakeApi({
    "GET /mf/search": {
      total: 2,
      items: [
        fund(1, "Motilal Oswal Midcap Fund - Direct Plan - Growth", { plan_is_worked_out: true }),
        fund(2, "Motilal Oswal Midcap Fund - Regular Plan - Growth"),
      ],
    },
  });
  const picked = vi.fn();
  function Holder() {
    const [value, setValue] = useState<PickedFund | null>(null);
    return (
      <FundPicker
        value={value}
        onChange={(next) => {
          setValue(next);
          picked(next?.scheme_code);
        }}
      />
    );
  }
  show(<Holder />);
  await userEvent.type(screen.getByLabelText("Fund", { selector: "input" }), "motilal");
  const searches = () => sent.filter((item) => item.call === "GET /mf/search");
  expect(searches()).toHaveLength(0);
  expect(await screen.findAllByRole("option")).toHaveLength(2);
  expect(searches()).toHaveLength(1);
  expect(screen.getByText(/plan worked out from its NAV, code 1/)).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Close the list" }));
  expect(screen.queryByRole("option")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Open the list" }));
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  await waitFor(() => expect(picked).toHaveBeenLastCalledWith(2));
  expect(screen.getByLabelText("Fund", { selector: "input" })).toHaveValue("Motilal Oswal Midcap Fund - Regular Plan - Growth");
});
