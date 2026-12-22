import { today } from "./format";

const DAY = 86_400_000;
const SOON = 5;

export const daysUntil = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today())) / DAY);

export const isSoon = (iso: string | null) => {
  if (!iso) return false;
  const days = daysUntil(iso);
  return days >= 0 && days < SOON;
};

/** Says how close a payment is when it is less than five days away. */
export function dueText(iso: string): string | null {
  if (!isSoon(iso)) return null;
  const days = daysUntil(iso);
  if (days === 0) return "Due today";
  return days === 1 ? "Due tomorrow" : `Due in ${days} days`;
}

export function soonSummary(dates: (string | null)[]): string | null {
  const count = dates.filter(isSoon).length;
  if (!count) return null;
  return count === 1 ? "1 SIP purchase is due in less than 5 days" : `${count} SIP purchases are due in less than 5 days`;
}
