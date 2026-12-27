/** The entry load of old SIPs. Funds sold units above the NAV until August 2009, and a SIP that had begun before then
 *  went on paying it until 15 April 2019. The server has the same sums in backend/app/calculations/entry_load.py. */
const BEGUN_BEFORE = "2009-08-01";
const ENDED = "2019-04-15";

export const mayHaveLoad = (firstPurchase: string) => !!firstPurchase && firstPurchase < BEGUN_BEFORE;

/** What a unit really cost. `load` is a percentage, and `on` is the day the unit is bought. */
export const priceWith = (load: string | null | undefined, nav: number, on: string) =>
  Number(load) && on < ENDED ? nav * (1 + Number(load) / 100) : nav;

/** Funds that buy shares nearly all took 2.25%. The others mostly took nothing. */
export const usualLoad = (category: string | null | undefined) =>
  /^(equity|elss|growth)|aggressive hybrid/i.test(category ?? "") ? "2.25" : "0";
