import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { today } from "../lib/format";
import { show } from "../test/render";
import { Form } from "./Form";
import { placeReason } from "./SubmitButton";
import { Field, Fold } from "./ui";

type InputProps = { label: string; hint?: string; check?: string; type?: string; [rule: string]: unknown };

function Question({ label, hint, check, start = "", ...rules }: InputProps & { start?: string }) {
  const [value, setValue] = useState(start);
  return (
    <Field label={label} hint={hint} check={check}>
      {(field) => <input {...field} {...rules} value={value} onChange={(event) => setValue(event.target.value)} />}
    </Field>
  );
}

test.each([
  ["Email", { type: "email" }, "ash@", "Invalid email. Write it like name@example.com."],
  ["Email", { type: "email" }, "ash@example", "Invalid email. Write it like name@example.com."],
  ["Password", { type: "password", minLength: 8 }, "short", "Too short. Add 3 more, to make 8 characters."],
  ["Amount (₹)", { type: "number", min: "0.01", step: "0.01" }, "0", "Enter more than 0."],
  ["Amount (₹)", { type: "number", min: "0.01", step: "0.01" }, "1.234", "Use at most 2 decimals."],
  ["Shares", { type: "number", min: "1", step: "1" }, "1.5", "Use a whole number."],
  ["Interest rate", { type: "number", min: "0", max: "100", step: "0.01" }, "120", "Enter 100 or less."],
])("%s %o: %s is explained once the field is left", async (label, rules, typed, message) => {
  show(<Question label={label} {...rules} />);
  await userEvent.type(screen.getByLabelText(label), typed);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await userEvent.tab();
  expect(screen.getByRole("alert")).toHaveTextContent(message);
  expect(screen.getByLabelText(label)).toHaveAccessibleDescription(message);
});

test("dates say which ones are allowed", () => {
  show(
    <>
      <Question label="Opened on" type="date" max={today()} />
      <Question label="Matures on" type="date" min="2024-02-01" />
    </>,
  );
  const leave = (label: string, value: string) => {
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    fireEvent.blur(screen.getByLabelText(label));
  };
  leave("Opened on", "2999-01-01");
  expect(screen.getByText("This date is in the future. Pick today or earlier.")).toBeInTheDocument();
  leave("Matures on", "2024-01-15");
  expect(screen.getByText("Too early. Pick 1 Feb 2024 or later.")).toBeInTheDocument();
});

test("an error takes the place of the hint and goes away as soon as it is fixed", async () => {
  show(<Question label="Email" type="email" hint="Used to log in" />);
  await userEvent.type(screen.getByLabelText("Email"), "ash@example");
  await userEvent.tab();
  expect(screen.queryByText("Used to log in")).not.toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Email"), ".com");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.getByText("Used to log in")).toBeInTheDocument();
});

test("a doubt replaces the hint but stops nothing", async () => {
  const send = vi.fn();
  show(
    <Form submit="Save" onSubmit={send}>
      <Question label="Amount" start="9" hint="In rupees" check="That is a lot" />
    </Form>,
  );
  expect(screen.getByText("That is a lot")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(send).toHaveBeenCalled();
});

test("the main button is off until everything is filled in, and says what is left", async () => {
  const send = vi.fn();
  show(
    <Form submit="Save" onSubmit={send}>
      <Question label="Name" required start="Ash" />
      <Question label="Amount (₹)" type="number" required />
      <Question label="Paid on" type="date" required />
      <Fold title="More">
        <Question label="Email" type="email" start="nope" />
      </Fold>
    </Form>,
  );
  const save = screen.getByRole("button", { name: "Save" });
  const reason = screen.getByRole("tooltip", { hidden: true });
  expect(save).toHaveAttribute("aria-disabled", "true");
  expect(save).toHaveAccessibleDescription(
    "Fill in to continue: Amount Paid on Check to continue: Email: Invalid email. Write it like name@example.com.",
  );
  expect(reason).not.toBeVisible();
  await userEvent.click(save);
  expect(send).not.toHaveBeenCalled();
  expect(reason).toBeVisible();
  expect(screen.getByText("Enter the amount.")).toBeInTheDocument();
  expect(save).toHaveFocus();
  expect(screen.getByLabelText("Email").closest("details")).toHaveAttribute("open");
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "5");
  fireEvent.change(screen.getByLabelText("Paid on"), { target: { value: "2024-01-15" } });
  await userEvent.type(screen.getByLabelText("Email"), "@example.com");
  expect(save).not.toHaveAttribute("aria-disabled");
  expect(screen.queryByRole("tooltip", { hidden: true })).not.toBeInTheDocument();
  await userEvent.click(save);
  expect(send).toHaveBeenCalledOnce();
});

test("the reason shows under the mouse and on keyboard focus, and Escape closes only the reason", async () => {
  const closed = vi.fn();
  show(
    <div onKeyDown={closed}>
      <Form submit="Save" onSubmit={vi.fn()}>
        <Question label="Name" required />
      </Form>
    </div>,
  );
  const save = screen.getByRole("button", { name: "Save" });
  const reason = screen.getByRole("tooltip", { hidden: true });
  await userEvent.hover(save);
  expect(reason).toBeVisible();
  await userEvent.unhover(save);
  expect(reason).not.toBeVisible();
  await userEvent.click(screen.getByLabelText("Name"));
  await userEvent.tab();
  expect(save).toHaveFocus();
  expect(reason).toBeVisible();
  closed.mockClear();
  await userEvent.keyboard("{Escape}");
  expect(reason).not.toBeVisible();
  expect(closed).not.toHaveBeenCalled();
});

test("the reason stays on the screen", () => {
  const button = (left: number, top: number) => new DOMRect(left, top, 80, 40);
  expect(placeReason(button(700, 500), { width: 200, height: 100 }, { width: 1000 })).toEqual({ top: 392, left: 580 });
  expect(placeReason(button(10, 500), { width: 200, height: 100 }, { width: 390 }).left).toBe(8);
  expect(placeReason(button(300, 50), { width: 200, height: 100 }, { width: 390 }).top).toBe(98);
});

test("Enter in a field goes to the first one that is left", async () => {
  show(
    <Form submit="Save" onSubmit={vi.fn()}>
      <Question label="Name" required />
      <Question label="City" required />
    </Form>,
  );
  await userEvent.type(screen.getByLabelText("City"), "Pune{Enter}");
  expect(screen.getByLabelText("Name")).toHaveFocus();
});

test("another reason is given in words too", async () => {
  const send = vi.fn();
  show(<Form submit="Save" onSubmit={send} blocked="Nothing is changed yet" />);
  expect(screen.getByRole("button", { name: "Save" })).toHaveAccessibleDescription("Nothing is changed yet");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(send).not.toHaveBeenCalled();
});

function Long({ saved, send }: { saved?: boolean; send: () => void }) {
  const [name, setName] = useState("");
  const box = (label: string, required = false) => (
    <Field label={label}>
      {(field) => <input {...field} required={required} value={name} onChange={(event) => setName(event.target.value)} />}
    </Field>
  );
  const steps = [
    { title: "First", content: box("Name", !saved) },
    { title: "Second", content: box("Again") },
  ];
  return <Form submit="Save" onSubmit={send} steps={steps} saved={saved} />;
}

test("a long form goes step by step and keeps the answers when going back", async () => {
  const send = vi.fn();
  show(<Long send={send} />);
  expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Name"), "Ash");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
  expect(screen.getByLabelText("Again")).toHaveFocus();
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(screen.getByLabelText("Name")).toHaveValue("Ash");
  await userEvent.click(screen.getByRole("button", { name: "Continue" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(send).toHaveBeenCalledOnce();
});

test("something saved before can be opened at any step and saved from there", async () => {
  const send = vi.fn();
  show(<Long saved send={send} />);
  await userEvent.click(screen.getByRole("button", { name: "Second" }));
  expect(screen.getByLabelText("Again")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "First" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(send).toHaveBeenCalledOnce();
});

test("a problem never shows while someone is typing, also when they come back to fix it", async () => {
  show(
    <Form submit="Log in" onSubmit={vi.fn()}>
      <Question label="Email" type="email" required />
      <Question label="Password" type="password" required />
    </Form>,
  );
  const button = screen.getByRole("button", { name: "Log in" });
  await userEvent.click(button);
  expect(screen.getAllByRole("alert")).toHaveLength(2);
  const email = screen.getByLabelText("Email");
  await userEvent.type(email, "y");
  expect(email).not.toHaveAttribute("aria-invalid");
  expect(screen.getAllByRole("alert").map((alert) => alert.textContent)).toEqual(["Enter the password."]);
  await userEvent.type(screen.getByLabelText("Password"), "secret");
  expect(screen.getByRole("alert")).toHaveTextContent("Invalid email");
  expect(button).toHaveAccessibleDescription(/^Check to continue: Email: Invalid email/);
  await userEvent.type(email, "o");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}"); // sending it is asking for the check
  expect(screen.getByRole("alert")).toHaveTextContent("Invalid email");
});
