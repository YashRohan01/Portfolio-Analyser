import { type Id, request, toQuery } from "./client";

export type WealthGroup = "ACCOUNTS" | "INVESTMENTS" | "CARDS" | "LOANS";

/** One account, holding, card or loan. What is owed is less than zero. */
export type WealthPart = { group: WealthGroup; kind: string; ref: string; name: string; value: string };

export type Attention = {
  kind: "CATEGORY" | "PAYMENT" | "SIP" | "INSTALMENT" | "EMI" | "CARD_BILL" | "LOW_BALANCE" | "NO_ACCOUNT" | "SAVINGS";
  text: string;
  is_urgent: boolean;
  ref: string | null;
};

export type Wealth = {
  total: string;
  accounts: string;
  investments: string;
  cards: string;
  loans: string;
  /** This month, without what was only added to the app. */
  change: string;
  newly_added: string;
  month: { since: string; income: string; spent: string; invested: string; left: string };
  parts: WealthPart[];
  attention: Attention[];
};

export type WealthPoint = { date: string; accounts: Id; investments: number; owed: number; total: number };

export const wealthApi = {
  get: () => request<Wealth>("/wealth"),
  timeline: (period: { since?: string; until?: string }) => request<WealthPoint[]>(`/wealth/timeline${toQuery(period)}`),
};
