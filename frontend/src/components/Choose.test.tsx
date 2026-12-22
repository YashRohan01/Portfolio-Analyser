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

test("steps are shown as one section of the bar each", () => {
  const { container } = show(<Progress titles={["One", "Two", "Three"]} at={1} />);
  expect(container.querySelectorAll(".progress-bar")).toHaveLength(3);
});
