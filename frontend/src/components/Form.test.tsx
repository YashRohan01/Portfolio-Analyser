import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { today } from "../lib/format";
import { show } from "../test/render";
import { Form } from "./Form";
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

test("the main button says what is missing, and pressing it goes there", async () => {
  const send = vi.fn();
  show(
    <Form submit="Save" onSubmit={send}>
      <Question label="Name" required start="Ash" />
      <Question label="Amount (₹)" type="number" required />
      <Fold title="More">
        <Question label="Email" type="email" start="nope" />
      </Fold>
    </Form>,
  );
  const save = screen.getByRole("button", { name: "Save" });
  expect(save).toHaveAccessibleDescription("Check the email");
  await userEvent.click(save);
  expect(send).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Amount (₹)")).toHaveFocus();
  expect(screen.getByText("Enter the amount.")).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Amount (₹)"), "5");
  await userEvent.click(save);
  expect(screen.getByLabelText("Email")).toHaveFocus();
  expect(screen.getByLabelText("Email").closest("details")).toHaveAttribute("open");
  await userEvent.type(screen.getByLabelText("Email"), "@example.com");
  expect(save).not.toHaveAttribute("aria-disabled");
  await userEvent.click(save);
  expect(send).toHaveBeenCalledOnce();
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
  expect(button).toHaveAccessibleDescription("Check the email");
  await userEvent.type(email, "o");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(button).toHaveAccessibleDescription("Finish the email");
  await userEvent.keyboard("{Enter}"); // sending it is asking for the check
  expect(screen.getByRole("alert")).toHaveTextContent("Invalid email");
});
