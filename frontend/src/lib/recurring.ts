import { CalendarSync, CreditCard, Landmark, type LucideIcon, PiggyBank, Repeat } from "lucide-react";
import type { Id } from "../api/client";
import type { Planned } from "../api/accounts";
import type { Category } from "../api/categories";
import { categoryColor, categoryIcon } from "./categoryIcons";

type Look = { icon: LucideIcon; what: string; color: string; /** Where it is changed. */ to: (ref: string) => string };

/** The kinds of payments that come up by themselves. */
export const PAYMENT_KINDS: Record<Planned["kind"], Look> = {
  PAYMENT: { icon: Repeat, what: "Recurring payment", color: "var(--series-3)", to: () => "/recurring" },
  SIP: { icon: CalendarSync, what: "SIP", color: "var(--series-1)", to: (ref) => `/sips/${ref}` },
  INSTALMENT: { icon: PiggyBank, what: "Instalment", color: "var(--series-2)", to: (ref) => `/assets/${ref}` },
  EMI: { icon: Landmark, what: "Loan EMI", color: "var(--series-5)", to: () => "/wealth" },
  CARD_BILL: { icon: CreditCard, what: "Card bill", color: "var(--series-4)", to: (ref) => `/accounts/${ref}` },
};

/** What stands beside a payment without a logo: what it is for, such as a key for rent. A SIP keeps its first letters. */
export function paymentIcon(item: { kind: Planned["kind"]; category_id: Id | null }, categories: Category[]): Pick<Look, "icon" | "color"> | undefined {
  if (item.kind === "SIP") return undefined;
  const category = categories.find((one) => one.id === item.category_id);
  return category ? { icon: categoryIcon(category, categories), color: categoryColor(category, categories) } : PAYMENT_KINDS[item.kind];
}
