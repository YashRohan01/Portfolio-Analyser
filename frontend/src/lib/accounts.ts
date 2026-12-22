import { useQuery } from "@tanstack/react-query";
import { type Account, type AccountType, accountsApi } from "../api/accounts";
import { rupees } from "./format";

export const ACCOUNT_TYPES: { value: AccountType; label: string }[] = [
  { value: "SAVINGS", label: "Savings account" },
  { value: "SALARY", label: "Salary account" },
  { value: "CURRENT", label: "Current account" },
  { value: "CREDIT_CARD", label: "Credit card" },
  { value: "WALLET", label: "UPI wallet" },
  { value: "CASH", label: "Cash" },
];

export const useAccounts = () => useQuery({ queryKey: ["accounts"], queryFn: accountsApi.list });

export const typeName = (type: AccountType) => ACCOUNT_TYPES.find((item) => item.value === type)!.label;

/** Such as "Savings account, HDFC Bank, ending 1234". */
export const accountDetails = ({ type, bank, last4 }: Account) =>
  [typeName(type), bank, last4 && `ending ${last4}`].filter(Boolean).join(", ");

export const balanceText = ({ balance }: Pick<Account, "balance">) =>
  Number(balance) < 0 ? `${rupees(-Number(balance))} owed` : rupees(balance);

export const ACCOUNT_COLORS = [
  { name: "Red", value: "#E5484D" },
  { name: "Orange", value: "#F76B15" },
  { name: "Yellow", value: "#F5D90A" },
  { name: "Green", value: "#30A46C" },
  { name: "Teal", value: "#12A594" },
  { name: "Blue", value: "#3E63DD" },
  { name: "Purple", value: "#8E4EC6" },
  { name: "Pink", value: "#D6409F" },
  { name: "White", value: "#EDEDED" },
];
// The order they are given out in, so two accounts side by side are easy to tell apart
const TURNS = ["Blue", "Orange", "Teal", "Pink", "Yellow", "Purple", "Green", "Red", "White"].map(
  (name) => ACCOUNT_COLORS.find((item) => item.name === name)!.value,
);

/** The colour the user picked, or one of ours that stays the same for this account. */
export const colorOf = ({ id, color }: Pick<Account, "id" | "color">) => color ?? TURNS[(id - 1) % TURNS.length];

export const colorName = (color: string) => ACCOUNT_COLORS.find((item) => item.value === color.toUpperCase())?.name ?? color.toUpperCase();

/** For a new account: the first colour no other account has. */
export const freeColor = (accounts: Account[]) => {
  const taken = accounts.map(colorOf);
  return TURNS.find((color) => !taken.includes(color)) ?? TURNS[accounts.length % TURNS.length];
};

/** The colour of each account in a split by account. */
export const accountColors = (parts: { ref: number | null }[], accounts: Account[] = []) =>
  parts.map((part) => {
    const account = accounts.find((item) => item.id === part.ref);
    return account && colorOf(account);
  });
