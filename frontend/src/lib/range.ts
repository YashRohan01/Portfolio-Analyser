import { today } from "./format";

export type RangeKey = "1M" | "3M" | "6M" | "1Y" | "3Y" | "5Y" | "ALL" | "CUSTOM";

export const RANGES = [
  { value: "1M", label: "1M" },
  { value: "3M", label: "3M" },
  { value: "6M", label: "6M" },
  { value: "1Y", label: "1Y" },
  { value: "3Y", label: "3Y" },
  { value: "5Y", label: "5Y" },
  { value: "ALL", label: "All" },
  { value: "CUSTOM", label: "Custom" },
] as const satisfies readonly { value: RangeKey; label: string }[];

const MONTHS: Partial<Record<RangeKey, number>> = { "1M": 1, "3M": 3, "6M": 6, "1Y": 12, "3Y": 36, "5Y": 60 };

/** The same day some months earlier, or the last day of that month when it is shorter. */
export function monthsBefore(iso: string, months: number): string {
  const [year, month, day] = iso.split("-").map(Number);
  const index = year * 12 + month - 1 - months;
  const [newYear, newMonth] = [Math.floor(index / 12), (index % 12) + 1];
  const last = new Date(newYear, newMonth, 0).getDate();
  return `${newYear}-${String(newMonth).padStart(2, "0")}-${String(Math.min(day, last)).padStart(2, "0")}`;
}

export function sinceDate(key: RangeKey): string | undefined {
  const months = MONTHS[key];
  return months ? monthsBefore(today(), months) : undefined;
}

/** How far back a graph on the dashboard looks. */
export type Period = "7D" | "30D" | "60D" | "90D" | "1M" | "2M" | "3M" | "6M" | "1Y" | "MONTH" | "YEAR";

export const PERIODS = [
  { value: "7D", label: "Last 7 days" },
  { value: "30D", label: "Last 30 days" },
  { value: "60D", label: "Last 60 days" },
  { value: "90D", label: "Last 90 days" },
  { value: "1M", label: "1 month" },
  { value: "2M", label: "2 months" },
  { value: "3M", label: "3 months" },
  { value: "6M", label: "6 months" },
  { value: "1Y", label: "1 year" },
  { value: "MONTH", label: "This month" },
  { value: "YEAR", label: "This year" },
] as const satisfies readonly { value: Period; label: string }[];

const DAYS: Partial<Record<Period, number>> = { "7D": 7, "30D": 30, "60D": 60, "90D": 90 };
const SPANS: Partial<Record<Period, number>> = { "1M": 1, "2M": 2, "3M": 3, "6M": 6, "1Y": 12 };

/** The first and last day of a period. Today is the last of its days. */
export function periodDates(period: Period, until = today()): { since: string; until: string } {
  const days = DAYS[period];
  if (days) {
    const day = new Date(`${until}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() - days + 1);
    return { since: day.toISOString().slice(0, 10), until };
  }
  const months = SPANS[period];
  if (months) return { since: monthsBefore(until, months), until };
  return { since: period === "YEAR" ? `${until.slice(0, 4)}-01-01` : `${until.slice(0, 8)}01`, until };
}
