import { Link } from "react-router-dom";
import type { Holding } from "../api/portfolio";
import { holdingLink } from "../lib/assets";
import { longDate, percent, price, rupees, share, signedRupees, tone, units } from "../lib/format";

export function HoldingsTable({ holdings }: { holdings: Holding[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Holding</th>
            <th className="num">Units</th>
            <th className="num">Latest price</th>
            <th className="num">Invested</th>
            <th className="num">Worth</th>
            <th className="num">Total gain</th>
            <th className="num">Yearly</th>
            <th className="num">Share</th>
          </tr>
        </thead>
        <tbody>
          {holdings.map((item) => {
            const link = holdingLink(item.asset_type, item.ref);
            return (
              <tr key={`${item.asset_type}-${item.ref}`}>
                <td>
                  {link ? <Link to={link}>{item.name}</Link> : item.name}
                  {!item.is_open && <span className="sub">Fully sold</span>}
                </td>
                <td className="num">{units(item.units)}</td>
                <td className="num">
                  {price(item.price)}
                  <span className="sub">{item.price_date && longDate(item.price_date)}</span>
                </td>
                <td className="num">{rupees(item.invested)}</td>
                <td className="num">{rupees(item.value)}</td>
                <td className={`num ${tone(item.total_gain)}`}>
                  {signedRupees(item.total_gain)}
                  <span className="sub">{percent(item.gain_ratio)}</span>
                </td>
                <td className="num">{percent(item.yearly_return)}</td>
                <td className="num">{share(item.share)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
