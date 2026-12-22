import { request } from "./client";

export type LoanChange = {
  name: string;
  lender: string | null;
  emi: string | null;
  /** Day of the month. */
  emi_day: number | null;
  account_id: number | null;
};

export type Owed = { owed: string; on: string };

export type Loan = LoanChange & {
  id: number;
  account_name: string | null;
  owed: string;
  updated_on: string;
  next_due: string | null;
};

const at = (id: number) => `/loans/${id}`;

export const loansApi = {
  list: () => request<Loan[]>("/loans"),
  add: (body: LoanChange & Owed) => request<void>("/loans", { method: "POST", body }),
  change: (id: number, body: LoanChange) => request<void>(at(id), { method: "PUT", body }),
  setOwed: (id: number, body: Owed) => request<void>(`${at(id)}/owed`, { method: "PUT", body }),
  remove: (id: number) => request<void>(at(id), { method: "DELETE" }),
};
