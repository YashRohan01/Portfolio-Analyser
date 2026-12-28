import type { Id } from "../api/client";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Entry } from "../api/entries";
import { ACCOUNT } from "../test/accounts";
import { fakeApi, show } from "../test/render";
import { ColorStep } from "./ColorStep";
import { MoneyTable } from "./MoneyTable";

afterEach(() => vi.unstubAllGlobals());

const KOTAK = { ...ACCOUNT, name: "Kotak", color: "#E5484D" };

test("a colour of one's own is used once it is complete", async () => {
  const onChange = vi.fn();
  show(<ColorStep color="#E5484D" onChange={onChange} preview={KOTAK} />);
  expect(screen.getByRole("button", { name: "Red" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.type(screen.getByLabelText("Your own colour, optional"), "#2dd4b");
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.type(screen.getByLabelText("Your own colour, optional"), "f");
  expect(onChange).toHaveBeenCalledExactlyOnceWith("#2DD4BF");
});

test.each(["EXPENSE", "INCOME"])("a payee without a category is asked about in the list, and the answer is remembered: %s", async (kind) => {
  const category = (id: Id, name: string) => ({
    id,
    parent_id: null,
    key: name,
    name,
    is_hidden: false,
  });
  const sent = fakeApi({
    "GET /accounts": [KOTAK],
    "GET /categories": [category("1", "Groceries"), category("2", "Salary")],
    "PUT /entries/7": {},
  });
  const entry = {
    id: "7",
    kind,
    account_id: "1",
    account_name: "Kotak",
    to_account_id: null,
    entry_date: "2024-03-02",
    amount: "450",
    payee: "Raju",
    category_id: null,
    category_name: null,
    category_options: [],
    note: null,
  } as unknown as Entry;
  show(<MoneyTable items={[entry]} />);
  const answer = await screen.findByRole("button", { name: "Groceries" });
  expect(screen.getByRole("button", { name: "Salary" })).toBeInTheDocument();
  await userEvent.click(answer);
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /entries/7")?.body).toMatchObject({
      kind, // the category doesn't change what it is
      category_id: "1",
      remember: "ALWAYS",
      payee: "Raju",
    }),
  );
});

test("a payment that fits several categories offers those, and only this one is sorted", async () => {
  const main = (id: Id, name: string) => ({
    id,
    parent_id: null as number | null,
    key: name,
    name,
    is_hidden: false,
  });
  const sent = fakeApi({
    "GET /accounts": [KOTAK],
    "GET /categories": [
      main("1", "Transport"),
      main("2", "Party"),
      { ...main("3", "Cabs"), parent_id: "1" },
      { ...main("4", "Cabs"), parent_id: "2" },
    ],
    "PUT /entries/7": {},
  });
  const entry = {
    id: "7",
    kind: "EXPENSE",
    account_id: "1",
    account_name: "Kotak",
    entry_date: "2024-03-02",
    amount: "450",
    payee: "Uber",
    category_id: null,
    category_options: ["3", "4"],
  };
  show(<MoneyTable items={[entry as unknown as Entry]} />);
  await userEvent.click(await screen.findByRole("button", { name: "Party: Cabs" }));
  expect(screen.getByText("Which one was it?")).toBeInTheDocument();
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /entries/7")?.body).toMatchObject({ category_id: "4", remember: "ONCE" }),
  );
});
