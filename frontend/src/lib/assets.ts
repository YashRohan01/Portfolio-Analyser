export const MUTUAL_FUND = "MUTUAL_FUND";
export const STOCK = "STOCK";

export const INVESTMENT = "INVESTMENT";

export const ASSET_NAMES: Record<string, string> = {
  [MUTUAL_FUND]: "Mutual funds",
  [STOCK]: "Stocks and ETFs",
  [INVESTMENT]: "Other assets",
  PRIVATE: "Private investments", // what a family member hides but still counts
};

/** The types that take the same amount every month: of a bank, and of the post office. */
export const RECURRING_DEPOSITS = ["BANK_RD", "PO_RD"];

/** Where a holding's own page is, if it has one. */
export function holdingLink(assetType: string | null, ref: string | null): string | null {
  if (!ref) return null;
  if (assetType === MUTUAL_FUND) return `/funds/${ref}`;
  if (assetType === STOCK) return `/stocks/${encodeURIComponent(ref)}`;
  if (assetType === INVESTMENT) return `/assets/${ref}`;
  return null;
}

/** Where every purchase and sale of a fund or stock can be changed. */
export const tradesLink = (assetType: string, ref: string) =>
  `${holdingLink(assetType, ref)}?tab=${assetType === MUTUAL_FUND ? "history" : "mine"}`;

const KINDS = "/assets/kinds/";

/** The page of one type of other asset: BANK_FD is at /assets/kinds/bank-fd. */
export const kindLink = (key: string) => KINDS + key.toLowerCase().replaceAll("_", "-");
export const kindOf = (address: string) => address.toUpperCase().replaceAll("-", "_");

/** Groups in which one gram or coin is like another, so that it makes sense to add them up. */
export const COUNTED = ["Gold, silver and metals", "Crypto"];
export const isCounted = (kind: { group: string }) => COUNTED.includes(kind.group);
