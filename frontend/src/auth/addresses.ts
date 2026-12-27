/** Which address a page has. Every page of a user is under their username, such as /asha/accounts. */

/** Pages that anybody can be sent to, whoever is signed in. They keep their address. */
const OUTSIDE = ["link-google", "invites", "confirm-email"];

/** The first word of every page under a username. Keep it in step with App.tsx. */
export const PAGES = [
  "wealth",
  "accounts",
  "spending",
  "statements",
  "rules",
  "portfolio",
  "investments",
  "analysis",
  "transactions",
  "activity",
  "sips",
  "stocks",
  "assets",
  "funds",
  "search",
  "account",
  "family",
  "recurring",
  "goals",
];

const firstWord = (path: string) => path.split(/[/?#]/)[1]?.toLowerCase() ?? "";

export const isOutside = (path: string) => OUTSIDE.includes(firstWord(path));

/** Where this path is for the user whose pages start at `home`. An address of somebody else leads to the own dashboard. */
export function under(home: string, path: string): string {
  if (isOutside(path) || firstWord(path) === home.slice(1)) return path;
  return PAGES.includes(firstWord(path)) ? home + path : home;
}

const KEY = "kosh.return";

/** Remembered while someone signs in, also through Google, which leaves the app for a moment. */
export const rememberPlace = (path: string) => sessionStorage.setItem(KEY, path);

export function takePlace(): string | null {
  const path = sessionStorage.getItem(KEY);
  sessionStorage.removeItem(KEY);
  return path;
}
