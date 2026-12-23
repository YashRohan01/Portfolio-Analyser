import {
  ArrowDownLeft,
  ArrowLeftRight,
  Banknote,
  CircleHelp,
  Clapperboard,
  Gift,
  GraduationCap,
  HandCoins,
  HeartPulse,
  House,
  Landmark,
  type LucideIcon,
  Percent,
  Plane,
  ReceiptText,
  Scale,
  ShieldCheck,
  ShoppingBag,
  ShoppingBasket,
  Shapes,
  TramFront,
  Undo2,
  UtensilsCrossed,
} from "lucide-react";
import type { Category } from "../api/categories";
import type { Entry } from "../api/entries";

/** By the key of a built-in category, which stays the same when it gets another name. */
const ICONS: Record<string, LucideIcon> = {
  FOOD: UtensilsCrossed,
  GROCERIES: ShoppingBasket,
  TRANSPORT: TramFront,
  TRAVEL: Plane,
  SHOPPING: ShoppingBag,
  BILLS: ReceiptText,
  ENTERTAINMENT: Clapperboard,
  HEALTH: HeartPulse,
  HOME: House,
  EDUCATION: GraduationCap,
  INSURANCE: ShieldCheck,
  TAXES: Percent,
  GIFTS: Gift,
  LOANS: Landmark,
  CASH: Banknote,
  SALARY: HandCoins,
  REFUND: Undo2,
};

/** What a transaction was for, as a picture. The colour is the one of the built-in order, so it never changes. */
export function entryLook(entry: Entry, categories: Category[]): { icon: LucideIcon; color: string } {
  if (entry.kind === "TRANSFER") return { icon: ArrowLeftRight, color: "var(--ink-soft)" };
  if (entry.kind === "CORRECTION") return { icon: Scale, color: "var(--ink-soft)" };
  if (!entry.category_id) return { icon: CircleHelp, color: "var(--warn-ink)" };
  const at = categories.findIndex((item) => item.id === entry.category_id);
  const own = entry.kind === "INCOME" ? ArrowDownLeft : Shapes;
  return { icon: ICONS[categories[at]?.key ?? ""] ?? own, color: `var(--series-${(Math.max(at, 0) % 6) + 1})` };
}
