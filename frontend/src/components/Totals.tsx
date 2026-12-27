import type { ReactNode } from "react";
import type { Totals as TotalsData } from "../api/portfolio";
import { percent, rupees, signedRupees, tone } from "../lib/format";

type Figures = Pick<TotalsData, "invested" | "value" | "total_gain" | "gain_ratio" | "yearly_return"> & Partial<TotalsData>;

type Props = {
  totals: Figures;
  /** One row inside another card, instead of a card for each figure. */
  inline?: boolean;
  /** Something to say below the worth. */
  note?: string;
  /** More figures after these, each a `Figure`. */
  children?: ReactNode;
};

type FigureProps = { name: string; tone?: string; /** A line below it. */ note?: ReactNode; children: ReactNode };

/** One more figure beside the main ones. */
export function Figure({ name, tone, note, children }: FigureProps) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className={tone}>{children}</dd>
      {note && <dd>{note}</dd>}
    </div>
  );
}

/** The main figures of the portfolio or of one holding. */
export function Totals({ totals, inline, note, children }: Props) {
  return (
    <dl className={inline ? "totals" : "stats"}>
      <div>
        <dt>Worth now</dt>
        <dd>{rupees(totals.value)}</dd>
        {note && <dd>{note}</dd>}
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
      {children}
    </dl>
  );
}
