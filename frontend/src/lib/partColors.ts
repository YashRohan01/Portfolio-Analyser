/** The colours that tell the parts of a whole apart, in a ring or as bars. */

const TURNS = [1, 2, 3, 4, 5, 6].map((number) => `var(--series-${number})`);
export const REST = "var(--series-other)";

/** Kinds of money keep their colour on every page, whatever their order. */
const KINDS: Record<string, string> = {
  Equity: "var(--series-1)",
  Debt: "var(--series-4)",
  "Gold, silver and metals": "var(--series-3)",
  Cash: "var(--series-8)",
  Property: "var(--series-5)",
  Other: "var(--series-2)",
};

/** For bars, which carry their own names: the colours start over, so neighbours always differ. */
export const barColors = (names: string[]) =>
  partColors(names).map((color, index) => (color === REST ? TURNS[index % TURNS.length] : color));

/** One colour for each name, in order. Whatever comes after the colours run out is grey. */
export function partColors(names: string[]): string[] {
  if (names.includes("Equity") || names.includes("Debt")) return names.map((name) => KINDS[name] ?? REST);
  return names.map((_, index) => TURNS[index] ?? REST);
}
