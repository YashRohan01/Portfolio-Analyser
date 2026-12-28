import { PAGE } from "../api/client";
import { type PlannedDate, sipsApi, type SipPlan } from "../api/sips";
import { stocksApi } from "../api/stocks";
import type { SipEdits } from "../components/SipDates";

/** Where the page starts that shows this place in the plan. The newest purchase comes first. */
export const pageOf = (place: number, total: number) => Math.floor(Math.min(total - 1 - place, Math.max(total - 1, 0)) / PAGE) * PAGE;

/** The edits with the prices of a new plan. Everything that was typed stays. */
export async function repriced(edits: SipEdits, plan: SipPlan, total: number): Promise<SipEdits> {
  if (!("symbol" in plan)) return edits;
  const { changed, added } = edits;
  const places = Object.keys(changed).map(Number);
  const offsets = [...new Set(places.filter((place) => place < total).map((place) => pageOf(place, total)))];
  const pages = await Promise.all(offsets.map((offset) => sipsApi.preview(plan, offset)));
  const planned = new Map(pages.flatMap((page) => page.items).map((item) => [item.sequence, item]));

  const when = { price_at: plan.price_at ?? "CLOSE", price_time: plan.price_time ?? null };
  const quoted = async <Row extends PlannedDate>(row: Row): Promise<Row> => {
    if (row.own_nav) return row; // its price was typed
    const quote = await stocksApi.quote(plan.symbol, row.date, when);
    return { ...row, nav: quote.price, nav_date: quote.price_date };
  };
  const rows = places.map(async (place) => {
    const { planned: before, row } = changed[place];
    const now = planned.get(place) ?? before;
    const isMoved = row.date !== before.date;
    const next = isMoved ? await quoted(row) : { ...row, nav: now.nav, nav_date: now.nav_date, units: now.units, note: now.note };
    return [place, { planned: now, row: next }] as const;
  });
  const [newRows, newAdded] = await Promise.all([Promise.all(rows), Promise.all(added.map(quoted))]);
  return { ...edits, changed: Object.fromEntries(newRows), added: newAdded };
}
