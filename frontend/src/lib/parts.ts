import type { Part, Slice } from "../api/portfolio";

/** Which money the charts divide: what it is worth now, or what was put in. */
export type Money = "value" | "invested";

const SIZE_NAMES: Record<string, string> = {
  Large: "Large companies",
  Mid: "Mid-size companies",
  Small: "Small companies",
  Other: "Not classed",
};

export type PartSlice = Slice & { count: number };

export function toSlices(parts: Part[], money: Money = "value"): PartSlice[] {
  const held = parts.filter((part) => Number(part[money]) > 0);
  const whole = held.reduce((sum, part) => sum + Number(part[money]), 0);
  return held.map((part) => ({
    name: SIZE_NAMES[part.name] ?? part.name,
    value: part[money],
    share: String(Number(part[money]) / whole),
    count: part.count,
  }));
}

export const counted = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "UTI Nifty 50 Index Fund - Direct Plan - Growth" is clear enough without its plan, in a list of several. */
export const shortFund = (name: string) => name.replace(/\s*\((?:erstwhile|formerly)[^)]*\)/i, "").replace(/ - (?:direct|regular)\b.*$/i, "");
