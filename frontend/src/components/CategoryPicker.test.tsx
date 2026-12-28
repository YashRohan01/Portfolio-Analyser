import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Category, PaymentKind } from "../api/categories";
import type { Id } from "../api/client";
import { findCategories } from "../lib/findCategories";
import { fakeApi, show } from "../test/render";
import { CategoryPicker } from "./CategoryPicker";
import { Form } from "./Form";

const category = (id: Id, name: string, parent_id: Id | null = null, more: Partial<Category> = {}): Category => ({
  id,
  key: null,
  parent_id,
  name,
  is_hidden: false,
  ...more,
});

const ALL = [
  category("1", "Food"),
  category("2", "Party"),
  category("3", "Transport"),
  category("4", "Taxes"),
  category("5", "Income", null, { key: "OTHER_INCOME" }),
  category("11", "Groceries", "1"),
  category("12", "Eating out", "1"),
  category("21", "Alcohol", "2"),
  category("22", "Cab", "2"),
  category("31", "Cab", "3"),
  category("32", "Fuel", "3"),
  category("33", "Scabbard polish", "3", { is_hidden: true }),
];

const saved = vi.fn();
const changed = vi.fn();
function Picker({ start = null, required = false, kind = "EXPENSE" }: { start?: Id | null; required?: boolean; kind?: PaymentKind }) {
  const [value, setValue] = useState<Id | null>(start);
  return (
    <Form submit="Save" onSubmit={saved}>
      <CategoryPicker
        categories={ALL}
        kind={kind}
        value={value}
        onChange={(id) => {
          changed(id);
          setValue(id);
        }}
        none={required ? undefined : "No category"}
        required={required}
      />
    </Form>
  );
}

beforeEach(() => {
  saved.mockReset();
  changed.mockReset();
  fakeApi({ "GET /categories": ALL });
});
afterEach(() => vi.unstubAllGlobals());

const box = () => screen.getByLabelText("Category", { selector: "input" });
const shown = () =>
  screen.queryByRole("listbox") ? within(screen.getByRole("listbox")).queryAllByRole("option").map((item) => item.textContent) : null;
const option = (name: string) => screen.getByRole("option", { name });

test("typing cab shows Party and Transport, each with its cab", async () => {
  show(<Picker />);
  await userEvent.type(box(), "cab");
  expect(shown()).toEqual(["Party", "Cab", "Transport", "Cab"]);
  await userEvent.click(option("Transport: Cab"));
  expect(box()).toHaveValue("Transport: Cab");
  expect(shown()).toBeNull();
  expect(changed).toHaveBeenLastCalledWith("31");
});

test("income has the same categories, with Income at the top", async () => {
  show(<Picker kind="INCOME" />);
  await userEvent.click(box());
  expect(shown()).toEqual(["No category", "Income", "Food", "Party", "Transport", "Taxes"]);
});

test("a click on a category opens its subcategories and keeps the category", async () => {
  show(<Picker />);
  await userEvent.click(box());
  expect(shown()).toEqual(["No category", "Food", "Party", "Transport", "Taxes", "Income"]);
  await userEvent.click(option("Party"));
  expect(shown()).toEqual(["No category", "Food", "Party", "Alcohol", "Cab", "Transport", "Taxes", "Income"]);
  expect(box()).toHaveValue("Party");
  // Leaving now keeps just the category
  await userEvent.tab();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(shown()).toBeNull();
  expect(box()).toHaveValue("Party");
  expect(saved).toHaveBeenCalled();
});

test("a category without subcategories closes the list, and so does a second click", async () => {
  show(<Picker />);
  await userEvent.click(box());
  await userEvent.click(option("Taxes"));
  expect(shown()).toBeNull();
  await userEvent.click(box());
  await userEvent.click(option("Food"));
  await userEvent.click(option("Food"));
  expect(shown()).toBeNull();
  expect(box()).toHaveValue("Food");
});

test("works with the keyboard alone", async () => {
  show(<Picker />);
  await userEvent.type(box(), "cab{Enter}"); // the first cab, not the category above it
  expect(box()).toHaveValue("Party: Cab");
  await userEvent.clear(box());
  await userEvent.type(box(), "tran{Enter}{ArrowDown}{ArrowDown}{Enter}");
  expect(box()).toHaveValue("Transport: Fuel");
  await userEvent.keyboard("{ArrowDown}{Escape}");
  expect(shown()).toBeNull();
  expect(saved).not.toHaveBeenCalled();
});

test("words that were typed but not chosen are never dropped without a word", async () => {
  show(<Picker />);
  await userEvent.type(box(), "cab");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(saved).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Choose “cab” from the list, or empty this box.");
  await userEvent.clear(box());
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(saved).toHaveBeenCalled();
});

test("a full name that only one has is chosen by leaving the box", async () => {
  show(<Picker />);
  await userEvent.type(box(), "fuel");
  await userEvent.tab();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(box()).toHaveValue("Transport: Fuel");
  expect(saved).toHaveBeenCalled();
});

test("emptying the box takes the category away", async () => {
  show(<Picker start="22" />);
  expect(box()).toHaveValue("Party: Cab");
  await userEvent.clear(box());
  expect(changed).toHaveBeenLastCalledWith(null);
});

test("where a category is needed there is no choice of none", async () => {
  show(<Picker required />);
  await userEvent.click(box());
  expect(shown()).not.toContain("No category");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(saved).not.toHaveBeenCalled();
  expect(screen.getByRole("alert")).toHaveTextContent("Choose a category from the list.");
});

test("says so when nothing fits", async () => {
  show(<Picker />);
  await userEvent.type(box(), "zebra");
  expect(screen.getByText(/No category has “zebra” in it/)).toBeInTheDocument();
});

test.each([
  ["cab", ["Party>Cab", "Transport>Cab"]],
  ["CAB ", ["Party>Cab", "Transport>Cab"]],
  ["party cab", ["Party>Cab"]],
  ["par", ["Party>Alcohol,Cab"]],
  ["out", ["Food>Eating out"]],
  ["ab", []], // only from the start of a word
  ["-", []],
])("a search for %j", (search, expected) => {
  const usable = ALL.filter((item) => !item.is_hidden);
  expect(findCategories(usable, search).map(({ main, parts }) => `${main.name}>${parts.map((part) => part.name)}`)).toEqual(expected);
});
