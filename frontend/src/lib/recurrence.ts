import type { IntervalUnit, RepeatOn } from "../api/sips";
import { longDate } from "./format";

export type Recurrence = {
  unit: IntervalUnit;
  count: number;
  repeatOn: RepeatOn;
  end: "never" | "date" | "count";
  endDate: string;
  times: number;
};

export const MONTHLY: Recurrence = { unit: "MONTH", count: 1, repeatOn: "SAME_DAY", end: "never", endDate: "", times: 12 };

export const UNITS: Record<IntervalUnit, { repeat: string; one: string; many: string; max: number }> = {
  DAY: { repeat: "Repeat daily", one: "day", many: "days", max: 365 },
  WEEK: { repeat: "Repeat weekly", one: "week", many: "weeks", max: 52 },
  MONTH: { repeat: "Repeat monthly", one: "month", many: "months", max: 60 },
  YEAR: { repeat: "Repeat yearly", one: "year", many: "years", max: 20 },
};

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

export function recurrenceText(value: Recurrence, start: string): string {
  const unit = UNITS[value.unit];
  const every = value.count === 1 ? `Every ${unit.one}` : `Every ${value.count} ${unit.many}`;
  const rule = repeatOnFor(value, start);
  const day =
    rule === "SAME_DAY"
      ? ""
      : ` ${monthlyChoices(start)
          .find((choice) => choice.value === rule)!
          .label.replace("every", "the")}`;
  const end = { never: "forever", date: `until ${longDate(value.endDate)}`, count: `${value.times} times` }[value.end];
  return `${every}${day}, ${end}`;
}
