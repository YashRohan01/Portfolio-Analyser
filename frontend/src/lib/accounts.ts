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
