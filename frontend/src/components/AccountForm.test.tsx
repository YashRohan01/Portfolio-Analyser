import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { Account } from "../api/accounts";
import { balanceText, cardText } from "../lib/accounts";
import { ACCOUNT } from "../test/accounts";
import { choose } from "../test/choose";
import { fakeApi, show } from "../test/render";
import { AccountCard } from "./AccountCards";
import { BANKS, WALLETS } from "../lib/banks";
import { logoAddresses } from "../lib/logos";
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

const type = async (label: string, text: string) => {
  await userEvent.clear(screen.getByLabelText(label));
  await userEvent.type(screen.getByLabelText(label), text);
};

async function newCard() {
  const sent = fakeApi({ "GET /accounts": [], "POST /accounts": CARD });
  show(<AccountForm onClose={vi.fn()} />);
  await choose(screen.getByLabelText("Type"), "Credit card");
  await type("Name", "Amex");
  return sent;
}
const save = () => userEvent.click(screen.getByRole("button", { name: "Save account" }));
const sentCard = (sent: Awaited<ReturnType<typeof newCard>>) => sent.find((item) => item.call === "POST /accounts")?.body;

test("a card needs only its name, and the next step is offered", async () => {
  const onClose = vi.fn();
  const sent = fakeApi({ "GET /accounts": [], "POST /accounts": CARD });
  show(<AccountForm onClose={onClose} />);
  await choose(screen.getByLabelText("Type"), "Credit card");
  expect(screen.getByRole("button", { name: "Save account" })).toHaveAccessibleDescription("Fill in to continue: Name");
  expect(screen.getByText("More details, optional").closest("details")).not.toHaveAttribute("open");
  await type("Name", "Amex");
  await save();
  expect(await screen.findByRole("dialog", { name: "Amex is added" })).toBeInTheDocument();
  expect(sentCard(sent)).toMatchObject({ type: "CREDIT_CARD", name: "Amex", bank: null, opening_balance: null, opened_on: null, credit_limit: null });
  expect(screen.getByRole("button", { name: "Import statements" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add transaction" })).toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Later" }));
  expect(onClose).toHaveBeenCalled();
});

test.each(["Savings account", "Salary account", "Current account", "Credit card", "UPI wallet"])("a %s has a list of banks or apps", async (kind) => {
  fakeApi({ "GET /accounts": [] });
  show(<AccountForm onClose={vi.fn()} />);
  await choose(screen.getByLabelText("Type"), kind);
  await userEvent.click(screen.getByRole("combobox", { name: /^(Bank|App), optional/ }));
  expect(screen.getAllByRole("option").length).toBeGreaterThan(5);
});

test("a bank is searched, picked and changed", async () => {
  const sent = await newCard();
  const box = screen.getByRole("combobox", { name: "Bank, optional" });
  await userEvent.type(box, "sind");
  expect(screen.getAllByRole("option").map((item) => item.textContent)).toEqual(["IndusInd Bank", "Punjab & Sind Bank"]);
  await userEvent.click(screen.getByRole("option", { name: "IndusInd Bank" }));
  expect(box).toHaveValue("IndusInd Bank");
  await userEvent.click(box);
  expect(screen.getAllByRole("option")).toHaveLength(BANKS.length); // all of them again, not only the one that is chosen
  await userEvent.keyboard("{Escape}");
  await save();
  await waitFor(() => expect(sentCard(sent)).toMatchObject({ bank: "IndusInd Bank" }));
});

test("a bank that isn't in the list is kept as it was typed", async () => {
  const sent = await newCard();
  await userEvent.type(screen.getByRole("combobox", { name: "Bank, optional" }), "Village Bank");
  expect(screen.getByText("Bank not in the list. The name is kept as you typed it.")).toBeInTheDocument();
  await save();
  await waitFor(() => expect(sentCard(sent)).toMatchObject({ bank: "Village Bank" }));
});

test("each bank and nearly every wallet has a logo", () => {
  expect(BANKS.filter((name) => !logoAddresses(name).length)).toEqual([]);
  expect(WALLETS.filter((name) => !logoAddresses(name).length)).toEqual(["Freecharge", "MobiKwik"]);
});

test("the starting date is only asked for with an amount", async () => {
  await newCard();
  expect(screen.queryByLabelText("Starting date")).not.toBeInTheDocument();
  await type("Amount owed (₹), optional", "50");
  expect(screen.getByLabelText("Starting date")).toBeRequired();
});

test("emptying the amount of a card lets it follow its statements", async () => {
  const sent = fakeApi({ "GET /accounts": [CARD], "PUT /accounts/2": CARD });
  const onClose = vi.fn();
  show(<AccountForm existing={CARD} onClose={onClose} />);
  await userEvent.clear(screen.getByLabelText("Amount owed (₹), optional"));
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(sent.find((item) => item.call === "PUT /accounts/2")?.body).toMatchObject({ opening_balance: null, opened_on: null });
});

test("a new card by the credit that is left", async () => {
  const sent = await newCard();
  await userEvent.click(screen.getByRole("button", { name: "Credit I have left" }));
  await type("Credit limit (₹)", "150000");
  await type("Credit left (₹), optional", "142000.50");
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
  await type("Amount owed (₹), optional", "8000");
  expect(screen.getByText("−₹8,000", { selector: "b" })).toBeInTheDocument();
  await save();
  await waitFor(() =>
    expect(sent.find((item) => item.call === "POST /accounts")?.body).toMatchObject({ opening_balance: "8000", card_shows: "OWED" }),
  );
});

test("the credit left needs a limit", async () => {
  await newCard();
  await userEvent.click(screen.getByRole("button", { name: "Credit I have left" }));
  await type("Credit left (₹), optional", "100");
  await save();
  expect(screen.getByRole("alert")).toHaveTextContent("Enter the credit limit.");
});

test("switching turns the amount round, and a new limit doesn't change what is owed", async () => {
  const sent = fakeApi({ "GET /accounts": [CARD], "PUT /accounts/2": CARD });
  show(<AccountForm existing={CARD} onClose={vi.fn()} />);
  expect(screen.getByLabelText("Amount owed (₹), optional")).toHaveValue("8,000");
  await userEvent.click(screen.getByRole("button", { name: "Credit I have left" }));
  expect(screen.getByLabelText("Credit left (₹), optional")).toHaveValue("1,42,000");
  await type("Credit limit (₹)", "300000");
  expect(screen.getByLabelText("Credit left (₹), optional")).toHaveValue("2,92,000");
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
