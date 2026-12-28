/** Numbers and dates the way they are written in India. The API sends decimals as strings. */

export type Num = string | number | null | undefined;

const toNumber = (value: Num) => (value === null || value === undefined || value === "" ? null : Number(value));

function format(value: Num, options: Intl.NumberFormatOptions, scale = 1): string {
  const number = toNumber(value);
  if (number === null || Number.isNaN(number)) return "–";
  const text = new Intl.NumberFormat("en-IN", options).format(number / scale);
  return text.replace("-", "−");
}

export const rupees = (value: Num) => format(value, { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export const rupeesExact = (value: Num) =>
  format(value, { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const signedRupees = (value: Num) =>
  format(value, { style: "currency", currency: "INR", maximumFractionDigits: 0, signDisplay: "exceptZero" });

export const price = (value: Num) => format(value, { minimumFractionDigits: 2, maximumFractionDigits: 4 });

export const units = (value: Num) => format(value, { maximumFractionDigits: 3 });

/** The API sends ratios: 0.12 means 12%. */
export const percent = (value: Num) =>
  format(value, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });

/** With two decimals, for changes that are often far below 1%. */
export const percentExact = (value: Num) =>
  format(value, { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });

export const share = (value: Num) => format(value, { style: "percent", maximumFractionDigits: 1 });

/** An interest rate, which the API sends as 7.1 for 7.1%. */
export const yearlyRate = (value: Num) => {
  const text = format(value, { maximumFractionDigits: 2 });
  return text === "–" ? text : `${text}%`;
};

/** Ratios such as beta. */
export const decimal = (value: Num) => format(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Sizes of funds and companies, given in crore. */
export const crore = (value: Num) =>
  format(value, { style: "currency", currency: "INR", maximumFractionDigits: 0 }) + (toNumber(value) === null ? "" : " Cr");

/** Short axis labels: 45K, 1.2L, 3.4Cr. */
export function compactRupees(value: number): string {
  const size = Math.abs(value);
  const sign = value < 0 ? "−" : "";
  const short = (scale: number, suffix: string) => `${sign}₹${Number((size / scale).toFixed(2))}${suffix}`;
  if (size >= 1e7) return short(1e7, "Cr");
  if (size >= 1e5) return short(1e5, "L");
  if (size >= 1e3) return short(1e3, "K");
  return short(1, "");
}

/** Paise only where there are any: ₹140, but ₹140.50. */
export const rupeesShort = (value: Num) => (Number(Number(value).toFixed(2)) % 1 ? rupeesExact(value) : rupees(value));

const parse = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00`);

export const longDate = (iso: string | null | undefined) =>
  iso ? parse(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "–";

/** "28 December 26" */
export const writtenDate = (iso: string) => {
  const day = parse(iso);
  return `${day.getDate()} ${day.toLocaleDateString("en-IN", { month: "long" })} ${iso.slice(2, 4)}`;
};

/** "Today" and "Yesterday", then the date. This year's dates don't need the year. */
export function nearDate(iso: string): string {
  const days = Math.round((Date.parse(today()) - Date.parse(iso)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return iso.slice(0, 4) === today().slice(0, 4) ? longDate(iso).replace(/ \d{4}$/, "") : longDate(iso);
}

/** The day of a moment, in the user's own time zone, as yyyy-mm-dd. */
export function dayOf(moment: string): string {
  const at = new Date(moment);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** The time of a moment, such as 7:45 pm. */
export const clockTime = (moment: string) =>
  new Date(moment).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });

export const monthYear = (iso: string) => parse(iso).toLocaleDateString("en-IN", { month: "short", year: "numeric" });

export const weekday = (iso: string) => parse(iso).toLocaleDateString("en-IN", { weekday: "short" });

/** Today in the user's own time zone, as yyyy-mm-dd. */
export function today(): string {
  const now = new Date();
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The time of day here, as hh:mm. */
export function timeNow(): string {
  const now = new Date();
  return [now.getHours(), now.getMinutes()].map((part) => String(part).padStart(2, "0")).join(":");
}

/** "14:05:00" as "2:05 pm". */
export const timeOfDay = (time: string) => clockTime(`2000-01-01T${time}`);

export function dayAfter(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  return day.toISOString().slice(0, 10);
}

export function duration(days: number): string {
  if (days < 31) return `${days} ${days === 1 ? "day" : "days"}`;
  const months = Math.floor(days / 30.44);
  if (months < 12) return `${months} ${months === 1 ? "month" : "months"}`;
  const years = Math.floor(days / 365.25);
  const rest = Math.floor((days - years * 365.25) / 30.44);
  return `${years} ${years === 1 ? "year" : "years"}${rest > 0 ? ` ${rest} mo` : ""}`;
}

export const tone = (value: Num) => {
  const number = toNumber(value) ?? 0;
  return number > 0 ? "up" : number < 0 ? "down" : "";
};

/** For use inside a sentence. Names further on, such as Friday, keep their capital. */
export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
