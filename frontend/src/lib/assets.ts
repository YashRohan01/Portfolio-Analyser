export const ASSET_NAMES: Record<string, string> = { MUTUAL_FUND: "Mutual funds" };

/** Where a holding's own page is, if it has one. */
export function holdingLink(assetType: string | null, ref: string | null): string | null {
  if (assetType === "MUTUAL_FUND" && ref) return `/funds/${ref}`;
  return null;
}
