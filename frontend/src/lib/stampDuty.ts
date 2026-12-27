/** Stamp duty on buying mutual fund units: 0.005% of what is invested, taken out of what is paid.
 *  The server has the same sums in backend/app/calculations/stamp_duty.py. */
const RATE = 0.00005;
const SINCE = "2020-07-01";

const toPaise = (rupees: number) => Math.round(rupees * 100 + 1e-7);

/** The duty that is part of a payment. `on` is the day the units are bought. */
export const dutyIn = (paid: number, on: string) => (on >= SINCE ? toPaise((paid * RATE) / (1 + RATE)) / 100 : 0);

/** What is left to buy units with. */
export const investedOf = (paid: number, on: string) => (toPaise(paid) - toPaise(dutyIn(paid, on))) / 100;

/** What has to be paid to invest this much. */
export const paidFor = (invested: number, on: string) => (toPaise(invested) + (on >= SINCE ? toPaise(invested * RATE) : 0)) / 100;
