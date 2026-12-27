import { rupeesExact } from "../lib/format";

/** What was paid, and below it what was invested if stamp duty took some of it. */
export function PaidAmount({ amount, invested }: { amount: string; invested: string | null }) {
  return (
    <>
      {rupeesExact(amount)}
      {invested !== null && Number(invested) !== Number(amount) && <span className="sub">{rupeesExact(invested)} invested</span>}
    </>
  );
}
