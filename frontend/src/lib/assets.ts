export const MUTUAL_FUND = "MUTUAL_FUND";
export const STOCK = "STOCK";

export const INVESTMENT = "INVESTMENT";

export const ASSET_NAMES: Record<string, string> = {
  [MUTUAL_FUND]: "Mutual funds",
  [STOCK]: "Stocks and ETFs",
  [INVESTMENT]: "Other assets",
};

/** Where a holding's own page is, if it has one. */
export function holdingLink(assetType: string | null, ref: string | null): string | null {
  if (!ref) return null;
  if (assetType === MUTUAL_FUND) return `/funds/${ref}`;
  if (assetType === STOCK) return `/stocks/${encodeURIComponent(ref)}`;
  if (assetType === INVESTMENT) return `/assets/${ref}`;
  return null;
}
