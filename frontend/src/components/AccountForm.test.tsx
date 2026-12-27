import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Account } from "../api/accounts";
import { balanceText, cardText } from "../lib/accounts";
import { ACCOUNT } from "../test/accounts";
import { choose } from "../test/choose";
import { fakeApi, show } from "../test/render";
import { AccountCard } from "./AccountCards";
import { AccountForm, BalanceForm } from "./AccountForm";

const CARD: Account = {
  ...ACCOUNT,
  id: "2",
  type: "CREDIT_CARD",
  name: "Amex",
  opening_balance: "8000.00",
  credit_limit: "150000.00",
  balance: "-8000.00",
  available: "142000.00",
};

afterEach(() => vi.unstubAllGlobals());

const next = () => userEvent.click(screen.getByRole("button", { name: "Continue" }));
const type = async (label: string, text: string) => {
  await userEvent.clear(screen.getByLabelText(label));
  await userEvent.type(screen.getByLabelText(label), text);
};

async function newCard() {
  const sent = fakeApi({ "GET /accounts": [], "POST /accounts": CARD });
  show(<AccountForm onClose={vi.fn()} />);
  await choose(screen.getByLabelText("Type"), "Credit card");
  await type("Name", "Amex");
  await next();
  return sent;
}
const save = async () => {
  await next();
  await next();
  await userEvent.click(screen.getByRole("button", { name: "Save account" }));
};

test("a new card by the credit that is left", async () => {
  const sent = await newCard();
  await userEvent.click(screen.getByRole("button", { name: "Credit I have left" }));
  await type("Credit limit (₹)", "150000");
  await type("Credit left (₹)", "142000.50");
  expect(screen.getByText("−₹8,000")).toBeInTheDocument();
  await save();
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /accounts")?.body).toMatchObject({
      opening_balance: "7999.5",
      credit_limit: "150000",
      card_shows: "LEFT",
    }),
  );
});

test("a new card by what is owed counts below zero", async () => {
  const sent = await newCard();
  await type("Amount owed (₹)", "8000");
  expect(screen.getByText("−₹8,000")).toBeInTheDocument();
  await save();
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /accounts")?.body).toMatchObject({ opening_balance: "8000", card_shows: "OWED" }),
  );
});

test("the credit left needs a limit", async () => {
  await newCard();
  await userEvent.click(screen.getByRole("button", { name: "Credit I have left" }));
  await type("Credit left (₹)", "100");
  await next();
  expect(screen.getByRole("alert")).toHaveTextContent("Enter the credit limit.");
});

test("switching turns the amount round, and a new limit doesn't change what is owed", async () => {
  const sent = fakeApi({ "GET /accounts": [CARD], "PUT /accounts/2": CARD });
  show(<AccountForm existing={CARD} onClose={vi.fn()} />);
  await userEvent.click(screen.getByRole("button", { name: "Limit and balance" }));
  expect(screen.getByLabelText("Amount owed (₹)")).toHaveValue("8,000");
  await userEvent.click(screen.getByRole("button", { name: "Credit I have left" }));
  expect(screen.getByLabelText("Credit left (₹)")).toHaveValue("1,42,000");
  await type("Credit limit (₹)", "300000");
  expect(screen.getByLabelText("Credit left (₹)")).toHaveValue("2,92,000");
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() =>
    expect(sent.find((item) => item.call === "PUT /accounts/2")?.body).toMatchObject({
      opening_balance: "8000",
      credit_limit: "300000",
      card_shows: "LEFT",
    }),
  );
});

test("the balance of a card can be corrected from either side", async () => {
  const sent = fakeApi({ "POST /accounts/2/correction": CARD });
  show(<BalanceForm account={{ ...CARD, card_shows: "LEFT" }} onClose={vi.fn()} />);
  await type("Credit left today (₹)", "140000");
  expect(screen.getByText("−₹10,000")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "What I owe" }));
  expect(screen.getByLabelText("Amount owed today (₹)")).toHaveValue("10,000");
  await userEvent.click(screen.getByRole("button", { name: "Correct balance" }));
  await waitFor(() => expect(sent.find((item) => item.call === "POST /accounts/2/correction")?.body).toEqual({ balance: "10000" }));
});

test("what is owed is below zero and what is left is above it", () => {
  expect(balanceText(CARD)).toBe("−₹8,000 owed");
  expect(balanceText({ ...CARD, card_shows: "LEFT" })).toBe("₹1,42,000 left");
  expect(balanceText({ ...CARD, card_shows: "LEFT", credit_limit: null })).toBe("−₹8,000 owed");
  expect(balanceText(ACCOUNT)).toBe("₹1,25,000");
  expect(cardText(CARD)).toBe("You owe ₹8,000 and have ₹1,42,000 left");
  expect(cardText({ ...CARD, balance: "0", credit_limit: null })).toBe("You owe nothing");
  expect(cardText({ ...CARD, balance: "500", credit_limit: null })).toBe("You paid ₹500 more than you owed");
  expect(cardText(ACCOUNT)).toBeUndefined();
});

test("a card leads with the side that was chosen", () => {
  show(<AccountCard account={{ ...CARD, card_shows: "LEFT" }} color="#3E63DD" />);
  expect(screen.getByText("Credit left").nextElementSibling).toHaveTextContent("₹1,42,000");
  expect(screen.getByText("−₹8,000 owed")).toBeInTheDocument();
});
