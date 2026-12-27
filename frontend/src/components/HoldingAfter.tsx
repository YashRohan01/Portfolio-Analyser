import type { TradeTotals } from "../api/trades";
import { rupeesExact, units } from "../lib/format";
import { Figure } from "./Totals";

/** The main figures of what is about to be saved: what is invested, and how many units there are now. */
export function HoldingAfter({ totals }: { totals: TradeTotals | undefined }) {
  const known = totals && !totals.problem ? totals : undefined;
  const isSold = !!known && Number(known.sold) > 0;
  const earlier = known?.with_earlier ? "With what you already had" : undefined;
  return (
    <dl className="stats holding-after" aria-live="polite">
      <Figure name="Invested" note={isSold ? "In the units you still have" : earlier}>
        {known ? rupeesExact(known.invested) : "–"}
      </Figure>
      <Figure name="Units you have now" note={earlier}>
        {known ? units(known.units) : "–"}
      </Figure>
      {isSold && <Figure name="Received from sales">{rupeesExact(known.sold)}</Figure>}
    </dl>
  );
}
