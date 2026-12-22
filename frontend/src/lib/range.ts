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
