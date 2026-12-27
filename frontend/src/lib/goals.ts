import {
  Car,
  Flag,
  GraduationCap,
  HandCoins,
  Heart,
  House,
  type LucideIcon,
  Palmtree,
  Plane,
  ShieldCheck,
} from "lucide-react";
import type { ExpectedReturns, Goal, GoalKind, GoalStatus, ReturnKind } from "../api/goals";
import { longDate, monthYear, rupees } from "./format";

export const GOAL_KINDS: { value: GoalKind; label: string; icon: LucideIcon }[] = [
  { value: "EMERGENCY", label: "Emergency fund", icon: ShieldCheck },
  { value: "HOUSE", label: "House", icon: House },
  { value: "EDUCATION", label: "Education", icon: GraduationCap },
  { value: "WEDDING", label: "Wedding", icon: Heart },
  { value: "VEHICLE", label: "Vehicle", icon: Car },
  { value: "TRAVEL", label: "Travel", icon: Plane },
  { value: "RETIREMENT", label: "Retirement", icon: Palmtree },
  { value: "LOAN", label: "Paying off a loan", icon: HandCoins },
  { value: "OTHER", label: "Something else", icon: Flag },
];
export const goalIcon = (kind: GoalKind) => GOAL_KINDS.find((item) => item.value === kind)!.icon;

/** In the order they are asked for. */
export const RETURN_KINDS: { value: ReturnKind; key: "shares" | "debt" | "gold" | "cash" | "other"; label: string }[] = [
  { value: "SHARES", key: "shares", label: "Shares and equity funds" },
  { value: "DEBT", key: "debt", label: "Debt funds, bonds and deposits" },
  { value: "GOLD", key: "gold", label: "Gold and silver" },
  { value: "CASH", key: "cash", label: "Bank accounts and cash" },
  { value: "OTHER", key: "other", label: "Everything else" },
];
export const returnChoices = (rates: ExpectedReturns | undefined) =>
  RETURN_KINDS.map(({ value, key, label }) => ({ value, label, sub: rates && `${Number(rates[key])}% a year expected` }));

const WORDS: Record<GoalStatus, { text: string; look: string }> = {
  ON_TRACK: { text: "On track", look: "chip chip-good" },
  NEARLY: { text: "A little behind", look: "chip chip-wait" },
  BEHIND: { text: "Behind", look: "chip chip-bad" },
  NOTHING_LINKED: { text: "Nothing counts yet", look: "chip" },
  DONE: { text: "Done", look: "chip" },
};
export function statusOf({ status, is_due }: Pick<Goal, "status" | "is_due">) {
  if (!is_due || status === "DONE") return WORDS[status];
  return status === "ON_TRACK" ? { text: "Reached", look: "chip chip-good" } : { text: "Date has passed", look: "chip chip-bad" };
}

/** Where a goal stands, and what would close the gap. Only sums, never what to buy. */
export function progressText(goal: Goal): string {
  const { target, now, more_each_month: more, enough_on: later } = goal;
  if (goal.status === "DONE") return `Finished on ${longDate(goal.done_on)}.`;
  if (goal.is_due) return `${rupees(now)} of the ${rupees(target)} is there.`;
  if (goal.status === "ON_TRACK") return `${rupees(goal.expected)} expected by then, and ${rupees(target)} is needed.`;
  if (goal.status === "NOTHING_LINKED")
    return more === null ? `${rupees(target)} is needed.` : `It takes ${rupees(more)} each month from now on to get there.`;
  const missing = rupees(Number(target) - Number(goal.expected));
  const ways = [more !== null && `${rupees(more)} more each month closes the gap`, later && `the same money is enough by ${monthYear(later)}`];
  const text = ways.filter(Boolean).join(", or ");
  return `${missing} is missing. ${text ? `${text[0].toUpperCase()}${text.slice(1)}.` : ""}`.trim();
}
