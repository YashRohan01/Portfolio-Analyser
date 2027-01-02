import type { IntervalUnit, RepeatOn } from "../api/sips";
import { longDate } from "./format";

export type Recurrence = {
  unit: IntervalUnit;
  count: number;
  repeatOn: RepeatOn;
  /** For weeks: 0 is Sunday. Empty follows the first date. */
  weekday: number | null;
  end: "never" | "date" | "count";
  endDate: string;
  times: number;
};

export const MONTHLY: Recurrence = { unit: "MONTH", count: 1, repeatOn: "SAME_DAY", weekday: null, end: "never", endDate: "", times: 12 };

export const UNITS: Record<IntervalUnit, { repeat: string; one: string; many: string; max: number }> = {
  DAY: { repeat: "Repeat daily", one: "day", many: "days", max: 365 },
  WEEK: { repeat: "Repeat weekly", one: "week", many: "weeks", max: 52 },
  MONTH: { repeat: "Repeat monthly", one: "month", many: "months", max: 60 },
  YEAR: { repeat: "Repeat yearly", one: "year", many: "years", max: 20 },
};

/** Monday first. */
export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((label, index) => ({
  value: String((index + 1) % 7),
  label,
}));

const dateOf = (iso: string) => {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};

/** The weekday a weekly plan buys on. Null while there is nothing to go by. */
export const weekdayOf = (value: Recurrence, start: string): number | null => value.weekday ?? (start ? dateOf(start).getUTCDay() : null);

/** The first purchase: the picked date, or the first chosen weekday from then on. */
export function firstPurchase(value: Recurrence, start: string): string {
  if (!start || value.unit !== "WEEK" || value.weekday === null) return start;
  const day = dateOf(start);
  day.setUTCDate(day.getUTCDate() + ((value.weekday - day.getUTCDay() + 7) % 7));
  return day.toISOString().slice(0, 10);
}

const ORDINALS = ["first", "second", "third", "fourth"];

const parts = (iso: string) => {
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = new Date(year, month - 1, day).toLocaleDateString("en-IN", { weekday: "long" });
  return { day, weekday, lastDay: new Date(year, month, 0).getDate() };
};

/** The ways a monthly plan can pick its day, in the words of its first date: "on every fourth Friday". */
export function monthlyChoices(start: string): { value: RepeatOn; label: string }[] {
  const choices: { value: RepeatOn; label: string }[] = [{ value: "SAME_DAY", label: "on the same day each month" }];
  if (!start) return choices;
  const { day, weekday, lastDay } = parts(start);
  const week = Math.floor((day - 1) / 7);
  if (week < 4) choices.push({ value: "SAME_WEEKDAY", label: `on every ${ORDINALS[week]} ${weekday}` });
  if (day + 7 > lastDay) choices.push({ value: "LAST_WEEKDAY", label: `on every last ${weekday}` });
  return choices;
}

/** The chosen rule, unless the first date has changed and it no longer fits. */
export function repeatOnFor(value: Recurrence, start: string): RepeatOn {
  const fits = value.unit === "MONTH" && monthlyChoices(start).some((choice) => choice.value === value.repeatOn);
  return fits ? value.repeatOn : "SAME_DAY";
}

/** "Every 2 weeks on Monday" */
export function rhythmText(value: Recurrence, start: string): string {
  const unit = UNITS[value.unit];
  const every = value.count === 1 ? `Every ${unit.one}` : `Every ${value.count} ${unit.many}`;
  const rule = repeatOnFor(value, start);
  const weekday = value.unit === "WEEK" ? weekdayOf(value, start) : null;
  const day =
    weekday !== null
      ? ` on ${WEEKDAYS.find((choice) => choice.value === String(weekday))!.label}`
      : rule === "SAME_DAY"
        ? ""
        : ` ${monthlyChoices(start)
            .find((choice) => choice.value === rule)!
            .label.replace("every", "the")}`;
  return `${every}${day}`;
}

export function recurrenceText(value: Recurrence, start: string): string {
  const end = { never: "forever", date: `until ${longDate(value.endDate)}`, count: `${value.times} times` }[value.end];
  return `${rhythmText(value, start)}, ${end}`;
}

type NewRhythm = { interval_count: number; interval_unit: IntervalUnit; repeat_on: RepeatOn };

/** The payment after this one. Undefined where that depends on more than this day, such as the 31st after a 29 February. */
export function dayAfterNext(next: string, { interval_count: count, interval_unit: unit, repeat_on }: NewRhythm): string | undefined {
  const day = dateOf(next);
  if (unit === "DAY" || unit === "WEEK") day.setUTCDate(day.getUTCDate() + count * (unit === "WEEK" ? 7 : 1));
  else if (repeat_on !== "SAME_DAY" || day.getUTCDate() >= 28) return undefined;
  else day.setUTCMonth(day.getUTCMonth() + count * (unit === "YEAR" ? 12 : 1));
  return day.toISOString().slice(0, 10);
}
