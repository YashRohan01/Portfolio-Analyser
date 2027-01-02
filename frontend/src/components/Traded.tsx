import { useQuery } from "@tanstack/react-query";
import type { Holding } from "../api/portfolio";
import { transactionsApi } from "../api/transactions";
import { longDate, rupees, units } from "../lib/format";
import { Explained } from "./Explained";

const SHOWN = 8;

type Kind = "BUY" | "SELL";

/** How much was ever bought and sold of a fund, in brackets below what is left of it. Each says when. */
export function Traded({ item, what }: { item: Holding; what: "units" | "money" }) {
  const { traded } = item;
  if (!traded) return null;
  const [bought, sold] =
    what === "units" ? [units(traded.units_bought), units(traded.units_sold)] : [rupees(traded.bought), rupees(traded.sold)];
  return (
    <span className="sub traded">
      <Part item={item} kind="BUY">{`(${bought} bought)`}</Part>
      {Number(traded.units_sold) > 0 && <Part item={item} kind="SELL">{`(${sold} sold)`}</Part>}
    </span>
  );
}

function Part({ item, kind, children }: { item: Holding; kind: Kind; children: string }) {
  return (
    <Explained className="traded-part" button={children}>
      {() => <Dates schemeCode={item.ref} kind={kind} />}
    </Explained>
  );
}

/** The newest purchases or sales. They are only asked for once somebody looks. */
function Dates({ schemeCode, kind }: { schemeCode: string; kind: Kind }) {
  const { data, error } = useQuery({
    queryKey: ["transactions", "dates", schemeCode, kind],
    queryFn: () => transactionsApi.list({ scheme_code: schemeCode, txn_type: kind, limit: SHOWN }),
  });
  if (error) return "The dates can't be loaded right now. Open the fund to see its transactions.";
  if (!data) return "Looking up the dates…";
  const earlier = data.total - data.items.length;
  return (
    <>
      {kind === "BUY" ? "Bought on" : "Sold on"}
      <ul className="traded-dates">
        {data.items.map((row) => (
          <li key={row.id}>
            <span>{longDate(row.txn_date)}</span> <span>{units(row.units)} units</span> <span>{rupees(row.invested)}</span>
          </li>
        ))}
      </ul>
      {earlier > 0 && <p>And {earlier} earlier. Open the fund to see them all.</p>}
    </>
  );
}
