import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { NumberInput } from "./NumberInput";
import { Field } from "./ui";

function Amount({ start = "", onValue = () => {} }: { start?: string; onValue?: (value: string) => void }) {
  const [value, setValue] = useState(start);
  return (
    <Field label="Amount (₹)">
      {(field) => (
        <NumberInput
          {...field}
          money
          min="1"
          max="1000000"
          step="0.01"
          required
          placeholder="e.g. 350000"
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            onValue(event.target.value);
          }}
        />
      )}
    </Field>
  );
}

const box = () => screen.getByLabelText<HTMLInputElement>("Amount (₹)");

test("commas come with every key, and the value has none", async () => {
  const seen: string[] = [];
  render(<Amount onValue={(value) => seen.push(value)} />);
  expect(box()).toHaveAttribute("placeholder", "e.g. 3,50,000");
  const shown: string[] = [];
  for (const key of "350000.50") {
    await userEvent.type(box(), key);
    shown.push(box().value);
  }
  expect(shown).toEqual(["3", "35", "350", "3,500", "35,000", "3,50,000", "3,50,000.", "3,50,000.5", "3,50,000.50"]);
  expect(seen.at(-1)).toBe("350000.50");
  expect(seen.join("")).not.toContain(",");
  expect(screen.getByText("₹")).toBeInTheDocument();
});

test("the caret stays where a digit is typed or deleted in the middle", async () => {
  render(<Amount start="350000" />);
  await userEvent.type(box(), "1", { initialSelectionStart: 1, initialSelectionEnd: 1 });
  expect(box()).toHaveValue("31,50,000");
  expect(box().selectionStart).toBe(2);
  await userEvent.keyboard("{Backspace}");
  expect(box()).toHaveValue("3,50,000");
  expect(box().selectionStart).toBe(1);
});

test("deleting a comma deletes the digit before it", async () => {
  render(<Amount start="350000" />);
  await userEvent.type(box(), "{Backspace}", { initialSelectionStart: 5, initialSelectionEnd: 5 });
  expect(box()).toHaveValue("35,000");
});

test("letters are not taken, and a pasted amount is cleaned up", async () => {
  const seen = vi.fn();
  render(<Amount onValue={seen} />);
  await userEvent.type(box(), "12a.x5");
  expect(box()).toHaveValue("12.5");
  await userEvent.clear(box());
  await userEvent.click(box());
  await userEvent.paste("₹ 3,50,000.25");
  expect(box()).toHaveValue("3,50,000.25");
  expect(seen).toHaveBeenLastCalledWith("350000.25");
});

test.each([
  ["", "Enter the amount."],
  ["0", "Enter 1 or more."],
  ["2000000", "Enter 10,00,000 or less."],
  ["10.123", "Use at most 2 decimals."],
  ["-", "Invalid number. Use digits only."],
])("%s is refused when the field is left", async (typed, problem) => {
  render(<Amount />);
  if (typed) await userEvent.type(box(), typed);
  fireEvent.blur(box());
  expect(screen.getByRole("alert")).toHaveTextContent(problem);
});
