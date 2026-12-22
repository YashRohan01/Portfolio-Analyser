import { useEffect, useState } from "react";
import type { ChosenDate, PlannedDate, SipPreview } from "../api/sips";
import { transactionsApi } from "../api/transactions";
import { dueText } from "../lib/due";
import { lowerFirst, longDate, rupees, today, weekday } from "../lib/format";
import { useSelection } from "../lib/useSelection";
import { BulkBar } from "./BulkBar";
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

const amountOf = (item: PlannedDate, amount: string) => item.own_amount ?? amount;
const navOf = (item: PlannedDate) => item.own_nav ?? item.nav;

function unitsOf(item: PlannedDate, amount: string): string {
  if (item.own_units) return item.own_units;
  const nav = Number(navOf(item));
  return nav ? String(Number((Number(amountOf(item, amount)) / nav).toFixed(3))) : "";
}

/** What is sent to the server: only the figures that were typed. */
export const toChosenDate = (item: PlannedDate): ChosenDate => ({
  sequence: item.sequence,
  date: item.date,
  selected: item.selected,
  ...(item.own_amount ? { amount: item.own_amount } : {}),
  ...(item.own_nav ? { nav: item.own_nav } : {}),
  ...(item.own_units ? { units: item.own_units } : {}),
});

/** Every purchase before anything is saved. All fields can be changed, one by one or many at once. */
export function SipDates({ fund, amount, preview, dates, onChange }: Props) {
  const [page, setPage] = useState(0);
  const selection = useSelection(dates.map((item) => item.sequence));
  const included = dates.filter((item) => item.selected);
  const past = included.filter((item) => item.date <= today());
  const added = past.reduce((sum, item) => sum + Number(amountOf(item, amount)), 0);
  const pages = Math.ceil(dates.length / PAGE);
  const repeated = new Set(dates.map((item) => item.date).filter((date, index, all) => all.indexOf(date) !== index));

  const update = (sequences: number[], change: Partial<PlannedDate>) => {
    const wanted = new Set(sequences);
    onChange((current) => current.map((item) => (wanted.has(item.sequence) ? { ...item, ...change } : item)));
  };
  // Units typed earlier no longer fit a new amount or price
  const setAmount = (sequences: number[], value: string | null) => update(sequences, { own_amount: value, own_units: null });
  const setNav = (sequences: number[], value: string | null) => update(sequences, { own_nav: value, own_units: null });

  const move = async (item: PlannedDate, date: string) => {
    if (!date) return;
    const isPast = date <= today();
    update([item.sequence], {
      date,
      is_past: isPast,
      selected: true,
      note: null,
      nav: null,
      nav_date: null,
      units: null,
      own_units: null,
    });
    if (!isPast) return;
    try {
      const quote = await transactionsApi.nav(fund.scheme_code, date);
      // Only if the date wasn't changed again while waiting
      onChange((current) =>
        current.map((row) =>
          row.sequence === item.sequence && row.date === date ? { ...row, nav: quote.nav, nav_date: quote.nav_date } : row,
        ),
      );
    } catch (error) {
      update([item.sequence], { note: (error as Error).message });
    }
  };

  const note = (item: PlannedDate) => {
    if (repeated.has(item.date)) return "Same date twice. Change one of them.";
    if (!item.selected) return item.note ? `Skipped: ${item.note}` : "Skipped";
    if (item.own_nav) return "Your own price";
    if (item.note) return item.note;
    if (item.nav_date && item.nav_date !== item.date) return `NAV of ${longDate(item.nav_date)}`;
    return item.is_past ? "" : (dueText(item.date) ?? "Upcoming");
  };

  return (
    <>
      <p>
        {fund.scheme_name}, {rupees(amount)} {lowerFirst(preview.frequency)}.
      </p>
      {preview.warning && <p className="error-note">{preview.warning}</p>}
      <p aria-live="polite">
        <strong>
          {included.length} of {dates.length} purchases included.
        </strong>{" "}
        {past.length > 0 &&
          `${past.length} ${past.length === 1 ? "is in the past and adds" : "are in the past and add"} ${rupees(added)} to your portfolio now.`}
      </p>
      <BulkBar
        count={selection.selected.length}
        onAmount={(value) => setAmount(selection.selected, value)}
        onPrice={(value) => setNav(selection.selected, value)}
        onSkip={() => update(selection.selected, { selected: false })}
        onInclude={() => update(selection.selected, { selected: true })}
      />
      <div className="dates">
        <Table
          size="medium"
          rows={dates.slice(page * PAGE, (page + 1) * PAGE)}
          rowKey={(item) => item.sequence}
          rowClass={(item) => [item.selected ? "" : "off", selection.has(item.sequence) ? "chosen" : ""].join(" ")}
          columns={[
            {
              label: "Date",
              head: (
                <label className="check">
                  <input type="checkbox" aria-label="Select all" checked={selection.all} onChange={selection.toggleAll} />
                  Date
                </label>
              ),
              cell: (item) => (
                <span className="date-cell">
                  <input
                    type="checkbox"
                    aria-label={`Select ${longDate(item.date)}`}
                    checked={selection.has(item.sequence)}
                    onClick={(event) => selection.toggle(item.sequence, event)}
                    readOnly
                  />
                  <input
                    type="date"
                    aria-label={`Date of purchase ${item.sequence + 1}`}
                    value={item.date}
                    onChange={(event) => move(item, event.target.value)}
                  />
                  <span className="weekday">{weekday(item.date)}</span>
                </span>
              ),
              bare: true,
            },
            {
              label: "Amount (₹)",
              cell: (item) => (
                <NumberCell
                  label={`Amount of purchase ${item.sequence + 1}`}
                  value={amountOf(item, amount)}
                  min={1}
                  onCommit={(value) => setAmount([item.sequence], value)}
                />
              ),
            },
            {
              label: "Price (₹)",
              cell: (item) => (
                <NumberCell
                  label={`Price of purchase ${item.sequence + 1}`}
                  value={navOf(item) ?? ""}
                  placeholder="NAV that day"
                  onCommit={(value) => setNav([item.sequence], value)}
                />
              ),
            },
            {
              label: "Units",
              cell: (item) => (
                <NumberCell
                  label={`Units of purchase ${item.sequence + 1}`}
                  value={unitsOf(item, amount)}
                  placeholder="Worked out"
                  onCommit={(value) => update([item.sequence], { own_units: value })}
                />
              ),
            },
            { label: "Note", cell: (item) => <span className="note">{note(item)}</span> },
            {
              label: "Actions",
              kind: "actions",
              cell: (item) => (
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

type NumberCellProps = {
  label: string;
  value: string;
  placeholder?: string;
  min?: number;
  /** Called when the field is left or Enter is pressed. Null when it was emptied. */
  onCommit: (value: string | null) => void;
};

/** A number that is only taken over once it is finished, so half-typed figures don't change the other fields. */
export function NumberCell({ label, value, placeholder, min = 0.000001, onCommit }: NumberCellProps) {
  const shown = value === "" ? "" : String(Number(value));
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    if (text === shown) return;
    if (text === "" || Number(text) < min) {
      setText(shown);
      onCommit(null);
    } else onCommit(text);
  };
  return (
    <input
      className="code number-cell"
      type="number"
      inputMode="decimal"
      step="any"
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        commit();
      }}
    />
  );
}
