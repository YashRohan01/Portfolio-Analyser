import { longDate, today } from "./format";

/** The dates around the place where a purchase is being added, and the ends of the whole list. */
export type Gap = { after: string | null; before: string | null; first: string | null; last: string | null };

/**
 * Where a date belongs: in the gap itself, before every other purchase, after all of them,
 * between two other purchases, or later than today with nothing after it.
 */
export type Place = "here" | "first" | "last" | "elsewhere" | "future";

export function placeOf(date: string, { after, before, first, last }: Gap): Place {
  if (!first || date < first) return "first";
  if (!last || date > last) return date > today() ? "future" : "last";
  return (!after || date > after) && (!before || date < before) ? "here" : "elsewhere";
}

export function gapText({ after, before }: Gap): string {
  if (after && before) return `Between ${longDate(after)} and ${longDate(before)}`;
  if (after) return `After ${longDate(after)}, up to today`;
  return before ? `Before ${longDate(before)}` : "";
}

/** Nothing fits between two days that follow each other, or after a purchase that is still to come. */
export function hasRoom({ after, before }: Gap): boolean {
  if (after && before) return Date.parse(before) - Date.parse(after) > 86_400_000;
  return !after || after < today();
}

const earliest = (dates: (string | null | undefined)[]) => dates.filter((date): date is string => !!date).sort();
export const firstOf = (...dates: (string | null | undefined)[]) => earliest(dates)[0] ?? null;
export const lastOf = (...dates: (string | null | undefined)[]) => earliest(dates).at(-1) ?? null;
