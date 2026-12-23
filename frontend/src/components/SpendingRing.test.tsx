import type { Id } from "../api/client";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import type { SpendingPart } from "../api/entries";
import { fakeApi, show } from "../test/render";
import { SpendingBars } from "./SpendingBars";
import { SpendingRing } from "./SpendingRing";

afterEach(() => vi.unstubAllGlobals());

const part = (ref: Id | null, name: string, amount: number, share: number, parts: SpendingPart[] = []): SpendingPart => ({
  ref,
  name,
  amount: String(amount),
  share,
  previous: "0",
  parts,
});
const FOOD = part("1", "Food", 900, 0.75, [part("11", "Food delivery", 600, 2 / 3), part(null, "No subcategory", 300, 1 / 3)]);
const TRAVEL = part("2", "Travel", 300, 0.25);
const HDFC = part("5", "HDFC", 900, 0.75, [FOOD]);
const CASH = part("6", "Cash", 300, 0.25, [TRAVEL]);
const SPENDING = { by_category: [FOOD, TRAVEL], by_account: [HDFC, CASH] };

const legend = () => within(screen.getByRole("list")).getAllByRole("listitem");
const names = () => legend().map((row) => row.querySelector(".bar-name")?.textContent);
const open = (props: Partial<Parameters<typeof SpendingRing>[0]> = {}) => {
  fakeApi({ "GET /accounts": [] });
  show(<SpendingRing spending={SPENDING} {...props} />);
};

test("a category opens into its subcategories, and there is a way back", async () => {
  open();
  expect(names()).toEqual(["Food", "Travel"]);
  expect(screen.queryByRole("button", { name: "Travel" })).not.toBeInTheDocument(); // nothing more is known about it
  await userEvent.click(screen.getByRole("button", { name: "Food" }));
  expect(names()).toEqual(["Food delivery", "No subcategory"]);
  expect(screen.getByRole("navigation")).toHaveTextContent("All categories / Food, ₹900");
  await userEvent.click(screen.getByRole("button", { name: "All categories" }));
  expect(names()).toEqual(["Food", "Travel"]);
});

test("an account opens into its categories, and those into subcategories", async () => {
  open();
  await userEvent.click(screen.getByRole("button", { name: "Account" }));
  expect(names()).toEqual(["HDFC", "Cash"]);
  await userEvent.click(screen.getByRole("button", { name: "HDFC" }));
  expect(names()).toEqual(["Food"]);
  await userEvent.click(screen.getByRole("button", { name: "Food" }));
  expect(names()).toEqual(["Food delivery", "No subcategory"]);
  await userEvent.click(screen.getByRole("button", { name: "HDFC" }));
  expect(names()).toEqual(["Food"]);
  await userEvent.click(screen.getByRole("button", { name: "Category" }));
  expect(names()).toEqual(["Food", "Travel"]);
});

test("the keyboard goes on from the way back once a part is open", async () => {
  open();
  screen.getByRole("button", { name: "Food" }).focus();
  await userEvent.keyboard("{Enter}");
  expect(screen.getByRole("button", { name: "All categories" })).toHaveFocus();
});

test("parts too small for the ring are inside everything else, as shares of it", async () => {
  const many = Array.from({ length: 8 }, (_, index) => part(String(index), `Part ${index}`, 100, 1 / 8));
  open({ spending: { by_category: many, by_account: [] } });
  await userEvent.click(screen.getByRole("button", { name: "Everything else" }));
  expect(names()).toEqual(["Part 6", "Part 7"]);
  expect(legend()[0]).toHaveTextContent("50%");
});

test("for one account there is no split by account", () => {
  open({ single: true });
  expect(screen.queryByRole("button", { name: "Account" })).not.toBeInTheDocument();
});

test("a part that isn't there in another period doesn't leave an empty ring", async () => {
  fakeApi({ "GET /accounts": [] });
  function Periods() {
    const [now, setNow] = useState(SPENDING);
    return (
      <>
        <button onClick={() => setNow({ by_category: [TRAVEL], by_account: [CASH] })}>Last month</button>
        <SpendingRing spending={now} />
      </>
    );
  }
  show(<Periods />);
  await userEvent.click(screen.getByRole("button", { name: "Food" }));
  await userEvent.click(screen.getByRole("button", { name: "Last month" }));
  expect(names()).toEqual(["Travel"]);
});

test("bars show their details, and a press inside says what it is in", async () => {
  const onShow = vi.fn();
  show(<SpendingBars parts={[HDFC, TRAVEL]} onShow={onShow} />);
  expect(screen.queryByText("Food")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Show details of Travel" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Show details of HDFC" }));
  await userEvent.click(screen.getByRole("button", { name: "Show details of Food" }));
  await userEvent.click(screen.getByRole("button", { name: "Food delivery" }));
  expect(onShow).toHaveBeenLastCalledWith(FOOD.parts[0], FOOD, HDFC);
  expect(screen.queryByRole("button", { name: "No subcategory" })).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Hide details of HDFC" }));
  expect(screen.queryByText("Food")).not.toBeInTheDocument();
});
