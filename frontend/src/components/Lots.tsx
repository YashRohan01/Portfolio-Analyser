import type { OpenLot, Sale } from "../api/portfolio";
import { duration, longDate, percent, price, rupees, rupeesExact, share, signedRupees, tone, units } from "../lib/format";

/** Every purchase that is still held, and what each unit of it has earned. */
export function OpenLots({ lots, unit = "unit" }: { lots: OpenLot[]; unit?: string }) {
  if (!lots.length) return null;
  return (
    <section>
      <h2>What each purchase is contributing</h2>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Bought</th>
              <th className="num">{unit === "unit" ? "Units" : "Shares"} left</th>
              <th className="num">Paid per {unit}</th>
              <th className="num">Worth</th>
              <th className="num">Gain per {unit}</th>
              <th className="num">Gain</th>
              <th className="num">Share of gain</th>
              <th className="num">Yearly</th>
            </tr>
          </thead>
          <tbody>
            {lots.map((lot) => (
              <tr key={lot.transaction_id}>
                <td className="nowrap">
                  {longDate(lot.bought_on)}
                  <span className="sub">held {duration(lot.held_days)}</span>
                </td>
                <td className="num">
                  {units(lot.units_left)}
                  {Number(lot.units_left) !== Number(lot.units_bought) && <span className="sub">of {units(lot.units_bought)}</span>}
                </td>
                <td className="num">{price(lot.buy_price)}</td>
                <td className="num">{rupees(lot.value)}</td>
                <td className={`num ${tone(lot.gain_per_unit)}`}>{rupeesExact(lot.gain_per_unit)}</td>
                <td className={`num ${tone(lot.gain)}`}>{signedRupees(lot.gain)}</td>
                <td className="num">{share(lot.share_of_gain)}</td>
                <td className="num">{percent(lot.yearly_return)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Each sale, matched to the purchases its units came from. */
export function Sales({ sales, unit = "unit" }: { sales: Sale[]; unit?: string }) {
  if (!sales.length) return null;
  return (
    <section>
      <h2>Sales, traced to their purchases</h2>
      <p className="hint">
        The oldest {unit}s are matched first. The gain in each heading uses average cost, so it can differ from the sum of the rows below it.
      </p>
      {sales.map((sale) => (
        <div key={sale.transaction_id} className="sale">
          <h3>
            {units(sale.units)} {unit}s sold on {longDate(sale.sold_on)} for {rupees(sale.amount)}{" "}
            <span className={tone(sale.average_cost_gain)}>({signedRupees(sale.average_cost_gain)})</span>
          </h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th className="num">{unit === "unit" ? "Units" : "Shares"}</th>
                  <th>Bought</th>
                  <th>Held for</th>
                  <th className="num">Paid per {unit}</th>
                  <th className="num">Sold per {unit}</th>
                  <th className="num">Gain per {unit}</th>
                  <th className="num">Gain</th>
                  <th className="num">Yearly</th>
                </tr>
              </thead>
              <tbody>
                {sale.parts.map((part, index) => (
                  <tr key={index}>
                    <td className="num">{units(part.units)}</td>
                    <td className="nowrap">{longDate(part.bought_on)}</td>
                    <td className="nowrap">{duration(part.held_days)}</td>
                    <td className="num">{price(part.buy_price)}</td>
                    <td className="num">{price(part.sell_price)}</td>
                    <td className={`num ${tone(part.gain_per_unit)}`}>{rupeesExact(part.gain_per_unit)}</td>
                    <td className={`num ${tone(part.gain)}`}>{signedRupees(part.gain)}</td>
                    <td className="num">{percent(part.yearly_return)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  );
}
