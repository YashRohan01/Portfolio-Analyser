import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { AddedDate, ChangedDate, PlannedDate, SipPlan, SipPreview } from "../api/sips";
import { sipsApi } from "../api/sips";
import type { SaleIn, TradeTotals } from "../api/trades";
import { PAGE } from "../api/client";
import { stocksApi } from "../api/stocks";
import { transactionsApi } from "../api/transactions";
import { lowerFirst, longDate, rupees, rupeesExact, rupeesShort, today, units, weekday, writtenDate } from "../lib/format";
import { coveredBy, isTooMuch, wholeOf } from "../lib/sipSize";
import { priceWith } from "../lib/entryLoad";
import { investedOf, paidFor } from "../lib/stampDuty";
import { priceTimeText } from "../lib/priceTime";
import { pageOf } from "../lib/repriced";
import { isComplete, toSale, type Trade, tradeOf, unfinished } from "../lib/trades";
import { firstOf, type Gap, lastOf } from "../lib/purchasePlace";
import { toast } from "../lib/toasts";
import { useSelection } from "../lib/useSelection";
import { AddPurchase, InsertButton } from "./AddPurchase";
import { BulkBar } from "./BulkBar";
import { OwnPriceTime } from "./OwnPriceTime";
import { Pager } from "./Pager";
import { Table } from "./Table";
import { Button, ErrorNote } from "./ui";
import { HoldingAfter } from "./HoldingAfter";
import { NumberCell, TradeAmount, tradeNote, TradePrice, TradeUnits, WrittenDate } from "./TradeCells";

/** What the user did to the schedule. The rows nobody touched stay on the server. */
export type SipEdits = {
  /** By place in the plan, with the row as it was planned. */
  changed: Record<number, { planned: PlannedDate; row: PlannedDate }>;
  /** Purchases put in between. Their numbers are below zero, and `after` is the place in the plan they follow. */
  added: (PlannedDate & { after: number })[];
  /** What was sold of it, with its place in the same way. */
  sales: (Trade & { after: number })[];
};

export const NO_EDITS: SipEdits = { changed: {}, added: [], sales: [] };

/** A sale among the purchases. Its number is far below those of added purchases. */
type SaleRow = { sequence: number; date: string; sale: SipEdits["sales"][number] };
type Row = PlannedDate | SaleRow;
const isSale = (row: Row): row is SaleRow => "sale" in row;
const saleRow = (sale: SipEdits["sales"][number]): SaleRow => ({ sequence: -1_000_000 - sale.id, date: sale.date, sale });

type Props = {
  /** What is bought. */
  name: string;
  plan: SipPlan;
  /** The first page of the schedule. */
  preview: SipPreview;
  edits: SipEdits;
  /** What is invested and held with these edits. */
  totals: TradeTotals | undefined;
  onChange: (update: (edits: SipEdits) => SipEdits) => void;
  /** Uses another time of the day for the purchases without a typed price. */
  onTime: (time: string) => Promise<void>;
};

/** What every purchase follows unless something else was typed for it. */
type Size = { amount: string | null; quantity: string | null; isShares: boolean; load: string | null };

const sizeOf = (plan: SipPlan, preview: SipPreview): Size => ({
  amount: plan.amount,
  quantity: preview.quantity,
  isShares: "symbol" in plan,
  load: plan.entry_load ?? null,
});
/** The day the units are bought, which decides on the stamp duty. */
const dayOf = (item: PlannedDate) => item.nav_date ?? item.date;
const navOf = (item: PlannedDate) => item.own_nav ?? item.nav;
/** What a unit really cost. A price that was typed already says so. */
const paidPerUnit = (item: PlannedDate, { load }: Size) => Number(item.own_nav) || priceWith(load, Number(item.nav), dayOf(item));

/** Empty while the amount depends on a price that isn't known yet. */
function amountOf(item: PlannedDate, size: Size): string {
  const { amount, quantity, isShares } = size;
  if (item.own_amount) return item.own_amount;
  if (!quantity) return amount!;
  const nav = paidPerUnit(item, size);
  const cost = Number(item.own_units ?? quantity) * nav;
  return nav ? (isShares ? cost : paidFor(cost, dayOf(item))).toFixed(2) : "";
}

/** What is left of the amount to buy units with. A stock or ETF has no stamp duty here. */
function investedIn(item: PlannedDate, size: Size): string {
  const amount = amountOf(item, size);
  if (size.isShares || !amount) return amount;
  return item.own_invested ?? investedOf(Number(amount), dayOf(item)).toFixed(2);
}

const isOverInvested = (item: PlannedDate, size: Size) =>
  item.selected && !!item.own_invested && Number(item.own_invested) > Number(amountOf(item, size));

function unitsOf(item: PlannedDate, size: Size): string {
  if (item.own_units) return item.own_units;
  if (size.quantity && !item.own_amount) return size.quantity;
  const nav = paidPerUnit(item, size);
  if (!nav) return "";
  const amount = Number(investedIn(item, size));
  const count = size.isShares ? coveredBy(amount, nav) : Number((amount / nav).toFixed(3));
  return count ? String(count) : "";
}

/** Typed units that cost more than the amount of the purchase. A fixed quantity costs what it costs. */
function isOver(item: PlannedDate, size: Size): boolean {
  const limit = item.own_amount ?? size.amount;
  const nav = Number(navOf(item));
  return item.selected && size.isShares && !!limit && !!item.own_units && !!nav && isTooMuch(Number(item.own_units), nav, Number(limit));
}

const typed = (item: PlannedDate): AddedDate => ({
  date: item.date,
  ...(item.own_amount ? { amount: item.own_amount } : {}),
  ...(item.own_invested ? { invested: item.own_invested } : {}),
  ...(item.own_nav ? { nav: item.own_nav } : {}),
  ...(item.own_units ? { units: item.own_units } : {}),
});

/** What is sent to the server: only what differs from the plan, with only the figures that were typed. */
export const toRequest = ({ changed, added, sales }: SipEdits): { changed: ChangedDate[]; added: AddedDate[]; sales: SaleIn[] } => ({
  changed: Object.values(changed).map(({ row }) => ({ sequence: row.sequence, selected: row.selected, ...typed(row) })),
  added: added.map(typed),
  sales: sales.filter(isComplete).map(toSale),
});

/** How many purchases are included, and how much of that is added to the portfolio right away. */
export function countSelected({ changed, added }: SipEdits, preview: SipPreview, plan: SipPlan) {
  const size = sizeOf(plan, preview);
  const rows = Object.values(changed);
  const isPast = (item: PlannedDate) => item.selected && item.date <= today();
  // Whole shares cost what they cost, which is not quite the amount
  const cost = (item: PlannedDate) =>
    size.isShares && navOf(item) ? Number(unitsOf(item, size)) * Number(navOf(item)) : Number(amountOf(item, size));
  const sum = (items: PlannedDate[], of: (item: PlannedDate) => number) => items.filter(isPast).reduce((all, item) => all + of(item), 0);
  const invested = (item: PlannedDate) => (size.isShares ? cost(item) : Number(investedIn(item, size)));
  const planned = rows.map((change) => change.planned);
  const untouched = preview.selected_past - rows.filter(({ planned }) => planned.selected && planned.is_past).length;
  const now = [...rows.map(({ row }) => row), ...added];
  return {
    included: preview.selected - rows.filter(({ planned }) => planned.selected).length + now.filter((item) => item.selected).length,
    past: untouched + now.filter(isPast).length,
    paid: Number(preview.past_amount) - sum(planned, cost) + sum(now, cost),
    invested: Number(preview.past_invested) - sum(planned, invested) + sum(now, invested),
  };
}

/** How much of a fixed amount the whole shares really cost. Null where all of it is always used, or no price is known. */
function usedOf(item: PlannedDate, size: Size): { used: number; amount: number } | null {
  const amount = Number(item.own_amount ?? size.amount);
  const nav = Number(navOf(item));
  if (!size.isShares || !item.selected || !amount || !nav || isOver(item, size)) return null;
  return { used: Number(unitsOf(item, size)) * nav, amount };
}

/** Why the SIP can't be created yet, if something typed takes more than the amount or is still missing. */
export function wrongIn({ changed, added, sales }: SipEdits, preview: SipPreview, plan: SipPlan): string | false {
  const size = sizeOf(plan, preview);
  const rows = [...Object.values(changed).map(({ row }) => row), ...added];
  const tooHigh = rows.find((item) => isOverInvested(item, size));
  if (tooHigh) return `More is invested on ${longDate(tooHigh.date)} than the ${rupeesExact(amountOf(tooHigh, size))} paid. Lower it`;
  const over = rows.find((item) => isOver(item, size));
  if (over) return `The units on ${longDate(over.date)} cost more than ${rupees(over.own_amount ?? size.amount)}. Lower them`;
  return unfinished(sales);
}

/** The purchases and sales before anything is saved, the latest first and a page at a time. All fields can be changed, one by one or many at once. */
export function SipDates({ name, plan, preview: firstPage, edits, totals, onChange, onTime }: Props) {
  const size = sizeOf(plan, firstPage);
  const { amount, quantity, isShares } = size;
  const showsInvested = !isShares && !quantity;
  const [offset, setOffset] = useState(0);
  const [adding, setAdding] = useState<{ gap: Gap; after: number } | null>(null);
  const page = useQuery({
    queryKey: ["sip-preview", plan, offset],
    queryFn: () => sipsApi.preview(plan, offset),
    initialData: offset === 0 ? firstPage : undefined,
    staleTime: Infinity,
    // The same rows stay while they get the prices of another time
    placeholderData: (before, query) => (query?.queryKey[2] === offset ? before : undefined),
  });
  const preview = page.data;
  const isLastPage = offset + PAGE >= firstPage.total;
  /** What was added or sold after this place in the plan, the latest first. */
  const follow = (place: number): Row[] =>
    [...edits.sales.filter((item) => item.after === place).map(saleRow), ...edits.added.filter((item) => item.after === place)].sort(
      (a, b) => b.date.localeCompare(a.date),
    );
  const rows: Row[] = [
    ...(preview?.items ?? []).flatMap((item) => [...follow(item.sequence), edits.changed[item.sequence]?.row ?? item]),
    ...(isLastPage ? follow(-1) : []),
  ];
  const purchases = rows.filter((row): row is PlannedDate => !isSale(row));
  const selection = useSelection(purchases.map((item) => item.sequence));
  const count = countSelected(edits, firstPage, plan);
  const all = firstPage.total + edits.added.length;
  const figures = new Map(edits.sales.filter(isComplete).map((item, index) => [item.id, totals?.trades[index]]));
  // Nothing is taken out if the last purchase was before there was stamp duty
  const each = showsInvested && investedOf(Number(amount), firstPage.last_date);

  const known = [...Object.values(edits.changed).map(({ row }) => row.date), ...edits.added.map((item) => item.date)];
  const lastPlace = firstPage.total - 1;
  const first = firstOf(edits.changed[0]?.row.date ?? plan.start_date, ...known);
  const last = lastOf(edits.changed[lastPlace]?.row.date ?? firstPage.last_past_date, ...known);
  const shown = new Set(rows.map((item) => item.sequence));
  const elsewhere = [...Object.values(edits.changed).map(({ row }) => row), ...edits.added].filter((item) => !shown.has(item.sequence));
  const dates = [...purchases, ...elsewhere].map((item) => item.date);
  const repeated = new Set(dates.filter((date, index) => dates.indexOf(date) !== index));

  /** Changes rows wherever they are kept. A planned row is remembered the first time it is touched. */
  const revise = (sequences: number[], change: (row: PlannedDate) => PlannedDate) => {
    const wanted = new Set(sequences);
    const planned = preview?.items ?? [];
    onChange((current) => {
      const changed = { ...current.changed };
      for (const sequence of wanted) {
        const before =
          changed[sequence] ?? planned.filter((item) => item.sequence === sequence).map((item) => ({ planned: item, row: item }))[0];
        if (before) changed[sequence] = { ...before, row: change(before.row) };
      }
      return {
        ...current,
        changed,
        added: current.added.map((item) => (wanted.has(item.sequence) ? { ...change(item), after: item.after } : item)),
      };
    });
  };
  const update = (sequences: number[], change: Partial<PlannedDate>) => revise(sequences, (row) => ({ ...row, ...change }));
  // Units typed earlier no longer fit a new amount or price
  const setAmount = (sequences: number[], value: string | null) =>
    update(sequences, {
      own_amount: value,
      own_invested: null,
      own_units: null,
    });
  const setInvested = (sequences: number[], value: string | null) => update(sequences, { own_invested: value, own_units: null });
  const setNav = (sequences: number[], value: string | null) =>
    revise(sequences, (row) => ({ ...row, own_nav: value, own_units: quantity && !row.own_amount ? row.own_units : null }));
  const setUnits = (sequences: number[], value: string | null) => {
    const own_units = value && isShares ? String(Math.max(1, wholeOf(Number(value)))) : value;
    update(sequences, quantity ? { own_units, own_amount: null } : { own_units });
  };

  const lookUp = async (sequence: number, date: string) => {
    try {
      const quote =
        "symbol" in plan
          ? await stocksApi
              .quote(plan.symbol, date, { price_at: plan.price_at ?? "CLOSE", price_time: plan.price_time ?? null })
              .then((found) => ({ nav: found.price, nav_date: found.price_date }))
          : await transactionsApi.nav(plan.scheme_code, date);
      // Only if the date wasn't changed again while waiting
      revise([sequence], (row) => (row.date === date ? { ...row, nav: quote.nav, nav_date: quote.nav_date } : row));
    } catch (error) {
      update([sequence], { note: (error as Error).message });
    }
  };

  const move = (item: PlannedDate, date: string) => {
    if (!date || date > today()) return;
    update([item.sequence], {
      date,
      is_past: true,
      selected: true,
      note: null,
      nav: null,
      nav_date: null,
      units: null,
      own_invested: null,
      ...(quantity ? {} : { own_units: null }),
    });
    lookUp(item.sequence, date);
  };

  const add = (purchase: AddedDate, place: "here" | "first" | "last") => {
    const after = place === "first" ? -1 : place === "last" ? lastPlace : adding!.after;
    const sequence = Math.min(0, ...edits.added.map((item) => item.sequence)) - 1;
    const row = {
      sequence,
      after,
      date: purchase.date,
      selected: true,
      is_past: purchase.date <= today(),
      note: null,
      nav: null,
      nav_date: null,
      units: null,
      own_amount: purchase.amount === amount ? null : purchase.amount,
      own_nav: purchase.nav,
      own_units: quantity && !purchase.amount && Number(purchase.units) === Number(quantity) ? null : purchase.units,
    };
    onChange((current) => ({ ...current, added: [...current.added, row] }));
    if (row.is_past && !row.own_nav) lookUp(sequence, row.date);
    setAdding(null);
    setOffset(pageOf(after, firstPage.total));
    toast(place === "first" ? "Added as the first purchase" : place === "last" ? "Added as the latest one" : "Purchase added");
  };

  const setSale = (id: number, change: Partial<SipEdits["sales"][number]>) =>
    onChange((current) => ({ ...current, sales: current.sales.map((item) => (item.id === id ? { ...item, ...change } : item)) }));
  /** A sale goes where its new date belongs, which can be on another page. */
  const moveSale = async (sale: SipEdits["sales"][number], date: string) => {
    if (!date || date > today()) return;
    setSale(sale.id, { date });
    const { sales } = await sipsApi.told({ plan, changes: [], trades: [{ kind: "SELL", date, everything: true }] });
    setSale(sale.id, { after: sales[0].after });
    setOffset(pageOf(sales[0].after, firstPage.total));
  };
  const addSale = () => {
    const id = Math.max(0, ...edits.sales.map((item) => item.id)) + 1;
    onChange((current) => ({ ...current, sales: [...current.sales, { ...tradeOf(id, "SELL", today()), after: lastPlace }] }));
    setOffset(0);
  };
  const saleCells = ({ sale }: SaleRow) => ({
    trade: sale,
    figures: figures.get(sale.id),
    onChange: (change: Partial<Trade>) => setSale(sale.id, change),
  });

  const placeIn = (row: Row) =>
    isSale(row) ? row.sale.after : row.sequence >= 0 ? row.sequence : (row as SipEdits["added"][number]).after;
  /** The row above is the later one. */
  const between = (above: Row | undefined, below: Row | undefined): ReactNode => {
    const olderPlace = firstPage.total - 1 - (offset + PAGE); // the first of the next page
    const older = isLastPage ? undefined : (follow(olderPlace)[0] ?? edits.changed[olderPlace]?.row);
    const newer = offset ? edits.changed[firstPage.total - offset]?.row : undefined;
    const gap = {
      after: below?.date ?? older?.date ?? preview?.before ?? null,
      before: above?.date ?? newer?.date ?? preview?.after ?? null,
      first,
      last,
    };
    const after = below ? placeIn(below) : isLastPage ? -1 : olderPlace;
    return <InsertButton gap={gap} onClick={() => setAdding({ gap, after })} />;
  };

  /** Added purchases are named by their date, because they have no place in the plan. */
  const numberOf = (item: PlannedDate) => (item.sequence < 0 ? `on ${longDate(item.date)}` : item.sequence + 1);

  const note = (item: PlannedDate) => {
    if (repeated.has(item.date)) return "Same date twice. Change one of them.";
    if (isOver(item, size)) return `Costs more than ${rupees(item.own_amount ?? size.amount)}`;
    if (isOverInvested(item, size)) return "More than you paid";
    if (!item.selected) return item.note ? `Skipped: ${item.note}` : "Skipped";
    if (item.own_nav) return "Your own price";
    if (item.note) return item.note;
    if (item.nav_date && item.nav_date !== item.date) return `Price of ${writtenDate(item.nav_date)}`;
    return item.sequence < 0 ? "Added by you" : "";
  };

  return (
    <>
      <p>
        {name}, {quantity ? `${units(quantity)} units` : rupees(amount)} {lowerFirst(firstPage.frequency)}
        {isShares && ` at ${priceTimeText({ price_at: plan.price_at ?? "CLOSE", price_time: plan.price_time ?? null })}`}.
        {isShares && !quantity && " Only whole units are bought, so a purchase can cost less than the amount, but never more."}
        {!!each && each < Number(amount) && (
          <>
            {" "}
            <strong>{rupeesExact(each)} of it is invested each time</strong>, after 0.005% stamp duty, and units are worked out from that.
          </>
        )}
        {Number(size.load) > 0 &&
          ` Until April 2019 each unit cost ${Number(size.load)}% more than its NAV, because of the entry load. The units below include that.`}
        {showsInvested && all > 0 && " If your statement says something else, change the figures below."}
      </p>
      {all + edits.sales.length > 0 && <HoldingAfter totals={totals} />}
      {totals?.problem && <p className="error-note">{totals.problem}</p>}
      {firstPage.warning && <p className="error-note">{firstPage.warning}</p>}
      <p aria-live="polite">
        <strong>{all ? `${count.past} of ${all} past purchases included.` : "Nothing to check yet, because no purchase is due."}</strong>{" "}
        {count.past > 0 && `${count.past === 1 ? "It adds" : "They add"} ${rupeesExact(count.invested)} to your portfolio now`}
        {count.past > 0 && (count.paid - count.invested >= 0.005 ? `, out of the ${rupeesExact(count.paid)} you paid. ` : ". ")}
        {firstPage.next_date && `The next purchase is on ${writtenDate(firstPage.next_date)} and is added for you once its price is out.`}
        {!firstPage.next_date && plan.end_date && `The SIP ends on ${writtenDate(plan.end_date)}, so nothing is bought after that.`}
      </p>
      {all + edits.sales.length > 0 && (
        <>
          {"symbol" in plan && <OwnPriceTime plan={plan} edits={edits} onTime={onTime} />}
          <div className="dates">
            <Table
              size="medium"
              rows={rows}
              between={between}
              rowKey={(item) => item.sequence}
              rowClass={(item) => [isSale(item) || item.selected ? "" : "off", selection.has(item.sequence) ? "chosen" : ""].join(" ")}
              columns={[
                {
                  label: "Date",
                  head: (
                    <label className="check">
                      <input type="checkbox" aria-label="Select all on this page" checked={selection.all} onChange={selection.toggleAll} />
                      Date
                    </label>
                  ),
                  cell: (item) =>
                    isSale(item) ? (
                      <>
                        <span className="date-cell of-sale">
                          <WrittenDate
                            label={`Date of sale ${item.sale.id}`}
                            value={item.date}
                            onChange={(date) => void moveSale(item.sale, date)}
                          />
                          <span className="weekday">{weekday(item.date)}</span>
                        </span>
                        <span className="sub">{tradeNote(item.sale, figures.get(item.sale.id))}</span>
                      </>
                    ) : (
                      <>
                        <span className="date-cell">
                          <input
                            type="checkbox"
                            aria-label={`Select ${longDate(item.date)}`}
                            checked={selection.has(item.sequence)}
                            onClick={(event) => selection.toggle(item.sequence, event)}
                            readOnly
                          />
                          <WrittenDate
                            label={`Date of purchase ${numberOf(item)}`}
                            value={item.date}
                            onChange={(date) => move(item, date)}
                          />
                          <span className="weekday">{weekday(item.date)}</span>
                        </span>
                        {note(item) && <span className="sub">{note(item)}</span>}
                      </>
                    ),
                  bare: true,
                },
                {
                  label: "Amount (₹)",
                  cell: (item) => {
                    if (isSale(item)) return <TradeAmount {...saleCells(item)} />;
                    const spent = usedOf(item, size);
                    return (
                      <>
                        <NumberCell
                          label={`Amount of purchase ${numberOf(item)}`}
                          money
                          value={amountOf(item, size)}
                          placeholder="Not yet"
                          min={1}
                          onCommit={(value) => setAmount([item.sequence], value)}
                        />
                        {spent && (
                          <span className="sub">
                            ({rupeesShort(spent.used)} used out of {rupeesShort(spent.amount)})
                          </span>
                        )}
                      </>
                    );
                  },
                },
                showsInvested && {
                  label: "Invested (₹)",
                  cell: (item) =>
                    isSale(item) ? null : (
                      <NumberCell
                        label={`Invested in purchase ${numberOf(item)}`}
                        money
                        value={investedIn(item, size)}
                        placeholder="Not yet"
                        min={0.01}
                        onCommit={(value) => setInvested([item.sequence], value)}
                      />
                    ),
                },
                {
                  label: "Price (₹)",
                  cell: (item) =>
                    isSale(item) ? (
                      <TradePrice {...saleCells(item)} />
                    ) : (
                      <NumberCell
                        label={`Price of purchase ${numberOf(item)}`}
                        money
                        value={navOf(item) ?? ""}
                        placeholder="Not yet"
                        onCommit={(value) => setNav([item.sequence], value)}
                      />
                    ),
                },
                {
                  label: "Units",
                  cell: (item) =>
                    isSale(item) ? (
                      <TradeUnits {...saleCells(item)} />
                    ) : (
                      <NumberCell
                        label={`Units of purchase ${numberOf(item)}`}
                        value={unitsOf(item, size)}
                        placeholder="Worked out"
                        onCommit={(value) => setUnits([item.sequence], value)}
                      />
                    ),
                },
                {
                  label: "Actions",
                  kind: "actions",
                  cell: (item) =>
                    isSale(item) ? (
                      <Button
                        kind="quiet"
                        aria-label={`Remove the sale on ${longDate(item.date)}`}
                        onClick={() =>
                          onChange((current) => ({ ...current, sales: current.sales.filter((sale) => sale.id !== item.sale.id) }))
                        }
                      >
                        Remove
                      </Button>
                    ) : item.sequence < 0 ? (
                      <Button
                        kind="quiet"
                        aria-label={`Remove ${longDate(item.date)}`}
                        onClick={() =>
                          onChange((current) => ({ ...current, added: current.added.filter((row) => row.sequence !== item.sequence) }))
                        }
                      >
                        Remove
                      </Button>
                    ) : (
                      <Button
                        kind="quiet"
                        aria-label={`${item.selected ? "Skip" : "Include"} ${longDate(item.date)}`}
                        onClick={() => update([item.sequence], { selected: !item.selected })}
                      >
                        {item.selected ? "Skip" : "Include"}
                      </Button>
                    ),
                },
              ]}
            />
          </div>
          {selection.selected.length < 2 && purchases.length > 1 && <p className="hint">Tick several purchases to change them together.</p>}
          {selection.selected.length > 1 && (
            <BulkBar
              count={selection.selected.length}
              by={quantity ? "quantity" : "amount"}
              onSize={(value) => (quantity ? setUnits : setAmount)(selection.selected, value)}
              onPrice={(value) => setNav(selection.selected, value)}
              onSkip={() => update(selection.selected, { selected: false })}
              onInclude={() => update(selection.selected, { selected: true })}
            />
          )}
          <ErrorNote error={page.error} />
          <div className="actions add-trades">
            <Button onClick={addSale}>
              <Plus size={16} aria-hidden />
              Add a sale
            </Button>
          </div>
          <Pager offset={offset} total={firstPage.total} onChange={setOffset} />
        </>
      )}
      {adding && <AddPurchase gap={adding.gap} amount={amount ?? ""} quantity={quantity} onAdd={add} onClose={() => setAdding(null)} />}
    </>
  );
}
