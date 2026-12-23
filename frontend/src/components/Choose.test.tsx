import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { show } from "../test/render";
import { Choose, ChooseMany } from "./Choose";
import { Progress } from "./Form";
import { Field } from "./ui";

const FRUIT = ["Apple", "Banana", "Cherry"].map((label) => ({ value: label.toLowerCase(), label }));

test("one of many is picked with a mouse or the arrow keys", async () => {
  function One() {
    const [value, setValue] = useState("apple");
    return <Field label="Fruit">{(field) => <Choose {...field} value={value} choices={FRUIT} onChange={setValue} />}</Field>;
  }
  show(<One />);
  const button = screen.getByLabelText("Fruit");
  expect(button).toHaveTextContent("Apple");
  await userEvent.click(button);
  await userEvent.click(screen.getByRole("option", { name: "Cherry" }));
  expect(button).toHaveTextContent("Cherry");
  await userEvent.click(button);
  expect(screen.getByRole("option", { name: "Cherry" })).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{ArrowUp}{Enter}");
  expect(button).toHaveTextContent("Banana");
});

test("several are ticked while the list stays open", async () => {
  const onChange = vi.fn();
  show(
    <Field label="Fruits">
      {(field) => <ChooseMany {...field} values={["apple"]} choices={FRUIT} all="All fruits" onChange={onChange} />}
    </Field>,
  );
  await userEvent.click(screen.getByLabelText("Fruits"));
  await userEvent.click(screen.getByRole("option", { name: "Banana" }));
  expect(onChange).toHaveBeenCalledWith(["apple", "banana"]);
  expect(screen.getByRole("option", { name: "Cherry" })).toBeInTheDocument();
});

test("all is a radio button that gives way to the first tick, and clears every tick", async () => {
  function Many() {
    const [values, setValues] = useState<string[]>([]);
    return (
      <Field label="Fruits">
        {(field) => <ChooseMany {...field} values={values} choices={FRUIT} all="All fruits" onChange={setValues} most={2} />}
      </Field>
    );
  }
  show(<Many />);
  const button = screen.getByLabelText("Fruits");
  await userEvent.click(button);
  const option = (name: string) => screen.getByRole("option", { name });
  const isChosen = (name: string) => option(name).getAttribute("aria-selected") === "true";
  expect(option("All fruits").querySelector(".mark")).not.toHaveClass("mark-check");
  expect(option("Apple").querySelector(".mark")).toHaveClass("mark-check");
  expect(isChosen("All fruits")).toBe(true);
  await userEvent.click(option("Apple"));
  expect([isChosen("All fruits"), isChosen("Apple")]).toEqual([false, true]);
  await userEvent.click(option("Banana"));
  await userEvent.click(option("Cherry")); // two are the most
  expect(option("Cherry")).toHaveAttribute("aria-disabled", "true");
  expect(button).toHaveTextContent("Apple and Banana");
  await userEvent.click(option("All fruits"));
  expect(["All fruits", "Apple", "Banana"].map(isChosen)).toEqual([true, false, false]);
  expect(option("Cherry")).not.toHaveAttribute("aria-disabled");
});

test("steps are shown as one section of the bar each", () => {
  const { container } = show(<Progress titles={["One", "Two", "Three"]} at={1} />);
  expect(container.querySelectorAll(".progress-bar")).toHaveLength(3);
});
