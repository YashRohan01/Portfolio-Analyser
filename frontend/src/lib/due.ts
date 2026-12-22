import { today } from "./format";

const DAY = 86_400_000;
const SOON = 5;

export const daysUntil = (iso: string) => Math.round((Date.parse(iso) - Date.parse(today())) / DAY);

export const isSoon = (iso: string | null) => {
  if (!iso) return false;
  const days = daysUntil(iso);
  return days >= 0 && days < SOON;
};

/** Says how close a payment is when it is less than five days away. `verb` can be "Matures", for example. */
export function dueText(iso: string, verb = "Due"): string | null {
  if (!isSoon(iso)) return null;
  const days = daysUntil(iso);
  if (days === 0) return `${verb} today`;
  return days === 1 ? `${verb} tomorrow` : `${verb} in ${days} days`;
}

/** What needs the user's attention, from the counts that come with the upcoming events. */
export function notices({ soon, overdue }: { soon: number; overdue: number }): string[] {
  const late = overdue === 1 ? "1 investment has matured" : `${overdue} investments have matured`;
  const near = soon === 1 ? "1 payment or maturity is" : `${soon} payments or maturities are`;
  return [overdue > 0 && `${late}. Record what you received`, soon > 0 && `${near} less than 5 days away`].filter((text) => text !== false);
}
