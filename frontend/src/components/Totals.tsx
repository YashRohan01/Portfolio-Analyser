import type { Totals as TotalsData } from "../api/portfolio";
import { percent, rupees, signedRupees, tone } from "../lib/format";

type Figures = Pick<TotalsData, "invested" | "value" | "total_gain" | "gain_ratio" | "yearly_return"> & Partial<TotalsData>;

/** The main figures of the portfolio or of one holding. */
export function Totals({ totals }: { totals: Figures }) {
  return (
    <dl className="totals">
      <div className="lead">
        <dt>Worth now</dt>
        <dd>{rupees(totals.value)}</dd>
      </div>
      <div>
        <dt>Invested</dt>
        <dd>{rupees(totals.invested)}</dd>
      </div>
      <div>
        <dt>Total gain</dt>
        <dd className={tone(totals.total_gain)}>
          {signedRupees(totals.total_gain)} <small>{percent(totals.gain_ratio)}</small>
        </dd>
      </div>
      <div>
        <dt>Yearly return</dt>
        <dd className={tone(totals.yearly_return)}>{percent(totals.yearly_return)}</dd>
      </div>
      {!!Number(totals.realised_gain) && (
        <div>
          <dt>From sales</dt>
          <dd className={tone(totals.realised_gain)}>{signedRupees(totals.realised_gain)}</dd>
        </div>
      )}
      {!!Number(totals.income) && (
        <div>
          <dt>Interest and dividends</dt>
          <dd className="up">{signedRupees(totals.income)}</dd>
        </div>
      )}
    </dl>
  );
}
