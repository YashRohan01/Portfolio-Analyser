import type { PriceAt } from "../api/stocks";

/** The time of day a stock or ETF is bought, which decides its price. `time` is "10:15", for a custom one. */
export type PriceTime = { price_at: PriceAt; price_time: string | null };

export const NAMES: Record<PriceAt, string> = { OPEN: "opening price", CLOSE: "closing price", CUSTOM: "price" };

/** "10:15" or "10:15:00" as "10:15 am". */
export function clockText(time: string): string {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

/** "the opening price" or "the 10:15 am price". */
export const priceTimeText = ({ price_at, price_time }: PriceTime) =>
  price_at === "CUSTOM" && price_time ? `the ${clockText(price_time)} price` : `the ${NAMES[price_at]}`;
