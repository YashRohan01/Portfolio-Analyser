import { useState } from "react";
import type { PlannedDate, SipPreview } from "../api/sips";
import { transactionsApi } from "../api/transactions";
import { dueText } from "../lib/due";
import { longDate, price, rupees, today, units, weekday } from "../lib/format";
import type { PickedFund } from "./FundPicker";
import { Table } from "./Table";
import { Button } from "./ui";

const PAGE = 60;

type Props = {
  fund: PickedFund;
  amount: string;
  preview: SipPreview;
  dates: PlannedDate[];
  onChange: (update: (dates: PlannedDate[]) => PlannedDate[]) => void;
};

/** Every purchase date, each one can be switched off or moved. */
export function SipDates({ fund, amount, preview, dates, onChange }: Props) {
  const [page, setPage] = useState(0);
  const selected = dates.filter((item) => item.selected);
  const past = selected.filter((item) => item.date <= today());
  const pages = Math.ceil(dates.length / PAGE);
  const repeated = new Set(dates.map((item) => item.date).filter((date, index, all) => all.indexOf(date) !== index));

  const update = (sequence: number, change: Partial<PlannedDate>) =>
    onChange((current) => current.map((item) => (item.sequence === sequence ? { ...item, ...change } : item)));

  const move = async (item: PlannedDate, date: string) => {
    if (!date) return;
    const isPast = date <= today();
    update(item.sequence, { date, is_past: isPast, selected: true, note: null, nav: null, nav_date: null, units: null });
    if (!isPast) return;
    try {
      const quote = await transactionsApi.nav(fund.scheme_code, date);
      // Only if the date wasn't changed again while waiting
      onChange((current) =>
        current.map((row) =>
          row.sequence === item.sequence && row.date === date
            ? { ...row, nav: quote.nav, nav_date: quote.nav_date, units: String(Number(amount) / Number(quote.nav)) }
            : row,
        ),
      );
    } catch (error) {
      update(item.sequence, { note: (error as Error).message });
    }
  };

  const note = (item: PlannedDate) => {
    if (repeated.has(item.date)) return "Same date twice. Change one of them.";
    if (item.note) return item.note;
    if (item.nav_date && item.nav_date !== item.date) return `NAV of ${longDate(item.nav_date)}`;
    return item.is_past ? "" : (dueText(item.date) ?? "Upcoming");
  };

  return (
    <>
      <p>
        {fund.scheme_name}, {rupees(amount)} {preview.frequency.toLowerCase()}.
      </p>
      {preview.warning && <p className="error-note">{preview.warning}</p>}
      <p aria-live="polite">
        <strong>
          {selected.length} of {dates.length} dates selected.
        </strong>{" "}
        {past.length > 0 &&
          `${past.length} ${past.length === 1 ? "is in the past and adds" : "are in the past and add"} ${rupees(past.length * Number(amount))} to your portfolio now.`}
      </p>
      <div className="actions">
        <Button onClick={() => onChange((all) => all.map((item) => ({ ...item, selected: item.note !== "Before the fund's first NAV" })))}>
          Select all
        </Button>
        <Button onClick={() => onChange((all) => all.map((item) => ({ ...item, selected: false })))}>Clear all</Button>
      </div>
      <div className="dates">
        <Table
          size="small"
          rows={dates.slice(page * PAGE, (page + 1) * PAGE)}
          rowKey={(item) => item.sequence}
          rowClass={(item) => (item.selected ? "" : "off")}
          columns={[
            {
              label: "Date",
              cell: (item) => (
                <span className="date-cell">
                  <input
                    type="checkbox"
                    aria-label={`Buy on ${longDate(item.date)}`}
                    checked={item.selected}
                    onChange={(event) => update(item.sequence, { selected: event.target.checked })}
                  />
                  <input
                    type="date"
                    aria-label={`Date of purchase ${item.sequence + 1}`}
                    min={preview.first_nav_date ?? undefined}
                    value={item.date}
                    onChange={(event) => move(item, event.target.value)}
                  />
                  {weekday(item.date)}
                </span>
              ),
              bare: true,
            },
            { label: "NAV", cell: (item) => price(item.nav), kind: "code" },
            { label: "Units", cell: (item) => units(item.units), kind: "code" },
            { label: "Note", cell: note },
          ]}
        />
      </div>
      {pages > 1 && (
        <div className="actions pager">
          <Button disabled={page === 0} onClick={() => setPage(page - 1)}>
            Earlier dates
          </Button>
          <span>
            Page {page + 1} of {pages}
          </span>
          <Button disabled={page === pages - 1} onClick={() => setPage(page + 1)}>
            Later dates
          </Button>
        </div>
      )}
    </>
  );
}
