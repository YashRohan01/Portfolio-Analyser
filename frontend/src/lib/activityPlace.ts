import type { Place } from "../api/activity";

const PAGES: Record<Place["page"], string> = {
  FUND: "/funds/",
  STOCK: "/stocks/",
  SIP: "/sips/",
  ASSET: "/assets/",
  ACCOUNT: "/accounts/",
  GOAL: "/goals/",
  STATEMENT: "/statements/",
  PAYMENTS: "/transactions",
  RECURRING: "/recurring",
  LOANS: "/wealth",
  GOALS: "/goals",
  CATEGORIES: "/rules",
  FAMILY: "/family",
};
/** What opens the list that the transaction is in. */
const LISTS: Partial<Record<Place["page"], Record<string, string>>> = {
  FUND: { tab: "history" },
  STOCK: { tab: "mine" },
  PAYMENTS: { kind: "bank" },
};

/** The page where something happened, with the transaction framed on it. */
export function placeLink({ page, ref, show, on }: Place): string {
  const path = PAGES[page] + (ref ? encodeURIComponent(ref) : "");
  return show && on ? `${path}?${new URLSearchParams({ ...LISTS[page], on, show })}` : path;
}
