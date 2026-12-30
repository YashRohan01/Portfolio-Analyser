import type { StatementLook } from "../api/statements";

/** An account that a statement is for and that isn't in Kosh yet. */
export type NewAccount = { key: string; name: string; bank: string | null; last4: string | null; is_card: boolean };

export const NEW = "new:";

export function newAccountFor({ bank, is_card, last4 }: StatementLook): NewAccount {
  const what = is_card ? (bank ? `${bank} card` : "Credit card") : (bank ?? "Bank account");
  return {
    key: `${NEW}${bank ?? ""}|${is_card ? "CARD" : "BANK"}|${last4 ?? ""}`,
    name: [what, last4].filter(Boolean).join(" "),
    bank,
    last4,
    is_card,
  };
}

/** Each account that is missing once, also when several statements are for it. */
export const newAccounts = (looks: StatementLook[]) => [
  ...new Map(looks.map((look) => [newAccountFor(look).key, newAccountFor(look)])).values(),
];

/** The account to start on. Nothing is chosen when several fit equally well. `given` is the one the user came from. */
export function suggested(look: StatementLook, given?: string): string | null {
  if (given && look.match !== "NUMBER") return given;
  if (look.account_id) return look.account_id;
  return look.possible > 1 ? null : newAccountFor(look).key;
}

/** Why this account was suggested, or what happens with it. */
export function reasonFor(look: StatementLook, chosen: string | null): string | undefined {
  if (chosen === null) return `${look.possible} of your accounts fit. Choose the right one`;
  if (chosen.startsWith(NEW)) return "Not in Kosh yet. It is added for you, and you can rename it later";
  if (chosen !== look.account_id) return undefined;
  const kind = look.is_card ? "card" : "account";
  if (look.match === "NUMBER") return `Matched by the number, which ends in ${look.last4}`;
  if (look.match === "BANK") return `Matched by the bank. It is your only ${kind} at ${look.bank}`;
  return `Your only ${kind} that fits. Check that it is the right one`;
}
