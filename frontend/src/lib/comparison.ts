import type { DiversityFilter } from "../api/portfolio";

/** Something that was picked by name. */
export type Thing = {
  /** Such as MUTUAL_FUND:122639. */
  key: string;
  name: string;
  /** In rupees, for a fund that isn't owned. */
  amount?: string;
};

export type Own = "ALL" | "MUTUAL_FUND" | "STOCK" | "CHOSEN";

/** What the diversity calculator is set to. */
export type Comparison = { own: Own; things: Thing[]; equally: boolean };

export const EVERYTHING: Comparison = { own: "ALL", things: [], equally: false };
/** For a fund that isn't owned, until the user says how much. */
export const FIRST_AMOUNT = "10000";
export const MOST_THINGS = 100;
export const MOST_FUNDS = 10;

export const isAdded = (thing: Thing) => thing.amount !== undefined;
const isAmount = (text: string) => /^\d{1,12}(\.\d{1,2})?$/.test(text) && Number(text) > 0;

/** The question to the server. A fund counts once its amount can be used. */
export function toFilter({ own, things, equally }: Comparison): DiversityFilter {
  const holding = own === "CHOSEN" ? things.filter((thing) => !isAdded(thing)).map((thing) => thing.key) : [];
  const fund = things.flatMap(({ key, amount }) => (amount !== undefined && isAmount(amount) ? `${key.split(":")[1]}:${amount}` : []));
  return {
    ...(own !== "ALL" && { own }),
    ...(holding.length && { holding }),
    ...(fund.length && { fund }),
    ...(equally && { equally }),
  };
}

export const isEmpty = (filter: DiversityFilter) => filter.own === "CHOSEN" && !filter.holding && !filter.fund;

/** Only these two, whether they are owned or not. */
export const onlyThese = (now: Comparison, pair: { key: string; name: string }[]): Comparison => ({
  own: "CHOSEN",
  equally: now.equally,
  things: pair.map(({ key, name }) => now.things.find((thing) => thing.key === key) ?? { key, name }),
});
