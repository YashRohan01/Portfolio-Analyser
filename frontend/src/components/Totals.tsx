import type { Totals as TotalsData } from "../api/portfolio";
import { percent, rupees, signedRupees, tone } from "../lib/format";

/** The first line of the page is a sentence, so the main number explains itself. */
export function Headline({ totals }: { totals: TotalsData }) {
  const sold = Number(totals.invested) === 0;
  if (sold) return <h1 className="headline">Everything here is sold. You made {signedRupees(totals.total_gain)}.</h1>;
  return (
    <h1 className="headline">
      {rupees(totals.invested)} invested is now worth {rupees(totals.value)}
    </h1>
  );
}

export function Totals({ totals }: { totals: TotalsData }) {
  const items = [
    { label: "Gain on what you hold", value: signedRupees(totals.unrealised_gain), tone: tone(totals.unrealised_gain) },
    { label: "Gain from sales", value: signedRupees(totals.realised_gain), tone: tone(totals.realised_gain) },
    ...(Number(totals.income) ? [{ label: "Interest and dividends", value: signedRupees(totals.income), tone: "up" }] : []),
    { label: "Yearly return", value: percent(totals.yearly_return), tone: tone(totals.yearly_return) },
  ];
  return (
    <dl className="totals">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd className={item.tone}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
