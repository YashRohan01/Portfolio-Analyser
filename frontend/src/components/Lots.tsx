import { HandCoins, ShoppingCart } from "lucide-react";
import type { Paged, PageFilter } from "../api/client";
import type { OpenLot, Sale } from "../api/portfolio";
import { duration, longDate, percent, price, rupees, rupeesExact, share, signedRupees, tone, units } from "../lib/format";
import { lotsOutline, of as outlineOf, salesOutline } from "../lib/outlines";
import { usePages } from "./Pager";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { ErrorNote, Title } from "./ui";

const plural = (unit: string) => `${unit[0].toUpperCase()}${unit.slice(1)}s`;

type Props<Row> = {
  /** Tells this holding apart from the others. */
  of: string;
  load: (page: PageFilter) => Promise<Paged<Row>>;
  unit?: string;
};

/** Every purchase that is still held, and what each unit of it has earned. */
export function OpenLots({ of, load, unit = "unit" }: Props<OpenLot>) {
  const lots = usePages(["lots", of], load);
  if (lots.error) return <ErrorNote error={lots.error} />;
  return (
    <Handoff data={lots.data} outline={outlineOf(lotsOutline, of)}>
      {({ items, total }) =>
        total > 0 && (
          <section className="card">
            <Title icon={ShoppingCart}>What each purchase is contributing</Title>
            <Table
              size="large"
              rows={items}
              rowKey={(lot) => lot.transaction_id}
              columns={[
                {
                  label: "Bought",
                  cell: (lot) => (
                    <>
                      {longDate(lot.bought_on)}
                      <span className="sub">held {duration(lot.held_days)}</span>
                    </>
                  ),
                  bare: true,
                },
                {
                  label: `${plural(unit)} left`,
                  cell: (lot) => (
                    <>
                      {units(lot.units_left)}
                      {Number(lot.units_left) !== Number(lot.units_bought) && <span className="sub">of {units(lot.units_bought)}</span>}
                    </>
                  ),
                  kind: "code",
                },
                { label: `Paid per ${unit}`, cell: (lot) => price(lot.buy_price), kind: "code" },
                { label: "Worth", brief: "value", cell: (lot) => rupees(lot.value), kind: "number" },
                {
                  label: `Gain per ${unit}`,
                  cell: (lot) => rupeesExact(lot.gain_per_unit),
                  kind: "number",
                  tone: (lot) => tone(lot.gain_per_unit),
                },
                { label: "Gain", brief: "under", cell: (lot) => signedRupees(lot.gain), kind: "number", tone: (lot) => tone(lot.gain) },
                { label: "Share of gain", cell: (lot) => share(lot.share_of_gain), kind: "number" },
                { label: "Yearly", cell: (lot) => percent(lot.yearly_return), kind: "number" },
              ]}
            />
            {lots.pager}
          </section>
        )
      }
    </Handoff>
  );
}

/** Each sale, matched to the purchases its units came from. */
export function Sales({ of, load, unit = "unit" }: Props<Sale>) {
  const sales = usePages(["sales", of], load);
  if (sales.error) return <ErrorNote error={sales.error} />;
  return (
    <Handoff data={sales.data} outline={outlineOf(salesOutline, of)}>
      {({ items, total }) =>
        total > 0 && (
          <section className="card">
            <Title icon={HandCoins}>Sales, traced to their purchases</Title>
            <p className="hint">
              The oldest {unit}s are matched first. The gain in each heading uses average cost, so it can differ from the sum of the rows
              below it.
            </p>
            {items.map((sale) => (
              <div key={sale.transaction_id} className="sale">
                <h3>
                  {units(sale.units)} {unit}s sold on {longDate(sale.sold_on)} for {rupees(sale.amount)}{" "}
                  <span className={tone(sale.average_cost_gain)}>({signedRupees(sale.average_cost_gain)})</span>
                </h3>
                <Table
                  size="large"
                  rows={sale.parts}
                  rowKey={(part) => `${part.bought_on}-${part.units}-${part.buy_price}`}
                  columns={[
                    {
                      label: "Bought",
                      cell: (part) => (
                        <>
                          {longDate(part.bought_on)}
                          <span className="sub">held {duration(part.held_days)}</span>
                        </>
                      ),
                      bare: true,
                    },
                    { label: plural(unit), cell: (part) => units(part.units), kind: "code" },
                    { label: `Paid per ${unit}`, cell: (part) => price(part.buy_price), kind: "code" },
                    { label: `Sold per ${unit}`, cell: (part) => price(part.sell_price), kind: "code" },
                    {
                      label: `Gain per ${unit}`,
                      cell: (part) => rupeesExact(part.gain_per_unit),
                      kind: "number",
                      tone: (part) => tone(part.gain_per_unit),
                    },
                    {
                      label: "Gain",
                      brief: "value",
                      cell: (part) => signedRupees(part.gain),
                      kind: "number",
                      tone: (part) => tone(part.gain),
                    },
                    { label: "Yearly", cell: (part) => percent(part.yearly_return), kind: "number" },
                  ]}
                />
              </div>
            ))}
            {sales.pager}
          </section>
        )
      }
    </Handoff>
  );
}
