/** Numbers while they are being typed: 350000 is shown as 3,50,000, and saved without the commas. */

const NUMBER = /^-?\d*\.?\d*$/;

/** Commas after the thousands, then after every two digits. Whatever is not a plain number stays as it is. */
export function grouped(plain: string): string {
  if (!NUMBER.test(plain)) return plain;
  const [whole, ...rest] = plain.split(".");
  return [whole.replace(/\B(?=(\d\d)*\d{3}$)/g, ","), ...rest].join(".");
}

/** What was typed or pasted, without commas, spaces and the rupee sign. Null if that is not a number. */
export function ungrouped(text: string): string | null {
  const plain = text.replace(/₹|\bRs\.?|\bINR\b|[,\s]/gi, "").replace("−", "-");
  return NUMBER.test(plain) ? plain : null;
}

/** The part of a half-typed number that counts already: nothing for "-", and 5 for "5.". */
export function settled(plain: string): string {
  const text = plain.replace(/\.$/, "");
  return text === "-" ? "" : text;
}

/** "e.g. 350000" as "e.g. 3,50,000" */
export const groupedInside = (text: string) => text.replace(/\d+(\.\d+)?/g, grouped);
