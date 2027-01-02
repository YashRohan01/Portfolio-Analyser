import type { AccountType } from "./accounts";
import type { Id } from "./client";
import type { IntervalUnit, RepeatOn } from "./sips";

/** What a form is filled in with, as somebody said it in the chat. Empty fields were not mentioned. */
export type FormStart = {
  name?: string | null;
  amount?: string | null;
  date?: string | null;
  end_date?: string | null;
  interval_count?: number | null;
  interval_unit?: IntervalUnit | null;
  repeat_on?: RepeatOn | null;
  account_id?: Id | null;
  category_id?: Id | null;
  note?: string | null;
  account_type?: AccountType | null;
  bank?: string | null;
  asset_type?: string | null;
};

/** An amount as it is typed: "500.00" becomes "500". */
export const typed = (amount: string | null | undefined) => (amount ? String(Number(amount)) : undefined);
