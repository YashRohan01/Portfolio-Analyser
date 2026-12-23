import type { Sip } from "../api/sips";
import { rupees, units } from "./format";

/** How large each purchase of a SIP is: the same money, or the same number of units. */
export type SizeBy = "amount" | "quantity";

/** A quantity of stocks and ETFs, which can't be bought in parts. The server rounds the same way. */
export const wholeOf = (count: number) => Math.floor(count + 0.5);

/** How many whole ones an amount covers. It never rounds up, except for the noise in a division. */
export const coveredBy = (amount: number, price: number) => Math.floor(amount / price + 1e-9);

/** Whether this many cost more than the amount, in whole paise. */
export const isTooMuch = (count: number, price: number, amount: number) => Math.round(count * price * 100) > Math.round(amount * 100);

const unitName = (kind: Sip["kind"], count: number) => `${kind === "STOCK" ? "share" : "unit"}${count === 1 ? "" : "s"}`;

/** "1 share" or "50.5 units". */
export const ownedText = (kind: Sip["kind"], count: string) => `${units(count)} ${unitName(kind, Number(count))}`;

/** "₹5,000" or "50 units". */
export const sizeText = ({ kind, amount, quantity }: Pick<Sip, "kind" | "amount" | "quantity">) =>
  quantity ? ownedText(kind, quantity) : rupees(amount);

/** What a quantity will cost is only known on the day. */
export const roughly = (item: { amount: string | null; is_estimate?: boolean }) =>
  item.is_estimate ? (Number(item.amount) ? `about ${rupees(item.amount)}` : "price not known yet") : rupees(item.amount);
