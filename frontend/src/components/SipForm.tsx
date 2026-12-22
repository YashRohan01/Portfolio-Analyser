import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { type IntervalUnit, type PlannedDate, type SipDetail, type SipPlan, type SipPreview, sipsApi } from "../api/sips";
import { today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { FundPicker, type PickedFund } from "./FundPicker";
import { SipDates } from "./SipDates";
import { Button, Dialog, ErrorNote, Field } from "./ui";

const UNITS: { value: IntervalUnit; one: string; many: string; max: number }[] = [
  { value: "DAY", one: "day", many: "days", max: 31 },
  { value: "WEEK", one: "week", many: "weeks", max: 26 },
  { value: "MONTH", one: "month", many: "months", max: 24 },
  { value: "YEAR", one: "year", many: "years", max: 10 },
];

type End = "never" | "date" | "count";
type Props = { onClose: () => void; onCreated?: (sip: SipDetail) => void };

/** Two steps: describe the plan, then check the full list of purchase dates before anything is saved. */
export function SipForm({ onClose, onCreated }: Props) {
  const [fund, setFund] = useState<PickedFund | null>(null);
  const [amount, setAmount] = useState("");
  const [count, setCount] = useState(1);
  const [unit, setUnit] = useState<IntervalUnit>("MONTH");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState<End>("never");
  const [endDate, setEndDate] = useState("");
  const [installments, setInstallments] = useState("12");
  const [preview, setPreview] = useState<SipPreview | null>(null);
  const [dates, setDates] = useState<PlannedDate[]>([]);

  const plan = (): SipPlan => ({
    scheme_code: fund!.scheme_code,
    amount,
    interval_count: count,
    interval_unit: unit,
    start_date: start,
    end_date: end === "date" ? endDate : null,
    installment_count: end === "count" ? Number(installments) : null,
  });

  const load = useMutation({
    mutationFn: () => sipsApi.preview(plan()),
    onSuccess: (result) => {
      setPreview(result);
      setDates(result.dates);
    },
  });
  const save = useSave(
    () => sipsApi.create({ ...plan(), dates: dates.map(({ sequence, date, selected }) => ({ sequence, date, selected })) }),
    (sip) => {
      onCreated?.(sip);
      onClose();
    },
  );

  if (preview) {
    return (
      <Dialog title="Check the purchase dates" onClose={onClose} wide>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(undefined);
          }}
        >
          <SipDates fund={fund!} amount={amount} preview={preview} dates={dates} onChange={setDates} />
          <ErrorNote error={save.error} />
          <div className="actions dialog-foot">
            <Button onClick={() => setPreview(null)}>Back</Button>
            <Button type="submit" kind="primary" disabled={save.isPending || !dates.some((item) => item.selected)}>
              {save.isPending ? "Creating…" : "Create SIP"}
            </Button>
          </div>
        </form>
      </Dialog>
    );
  }

  const chosen = UNITS.find((item) => item.value === unit)!;
  return (
    <Dialog title="Set up a SIP" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          load.mutate();
        }}
      >
        <FundPicker value={fund} onChange={setFund} />
        <div className="field-row">
          <Field label="Amount each time (₹)">
            {(field) => (
              <input
                {...field}
                type="number"
                inputMode="decimal"
                min="1"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            )}
          </Field>
          <Field label="First purchase" hint={start && start < today() ? "Past purchases are added for you" : undefined}>
            {(field) => <input {...field} type="date" required value={start} onChange={(e) => setStart(e.target.value)} />}
          </Field>
        </div>
        <fieldset>
          <legend>How often</legend>
          <div className="every">
            <span>Every</span>
            <select aria-label="Number" value={count} onChange={(e) => setCount(Number(e.target.value))}>
              {Array.from({ length: chosen.max }, (_, index) => (
                <option key={index + 1}>{index + 1}</option>
              ))}
            </select>
            <select
              aria-label="Period"
              value={unit}
              onChange={(e) => {
                const next = UNITS.find((item) => item.value === e.target.value)!;
                setUnit(next.value);
                setCount(Math.min(count, next.max));
              }}
            >
              {UNITS.map((item) => (
                <option key={item.value} value={item.value}>
                  {count === 1 ? item.one : item.many}
                </option>
              ))}
            </select>
          </div>
        </fieldset>
        <fieldset>
          <legend>Until</legend>
          <label className="choice">
            <input type="radio" name="end" checked={end === "never"} onChange={() => setEnd("never")} />I stop it
          </label>
          <label className="choice">
            <input type="radio" name="end" checked={end === "date"} onChange={() => setEnd("date")} />
            An end date
          </label>
          {end === "date" && (
            <input aria-label="End date" type="date" required min={start} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          )}
          <label className="choice">
            <input type="radio" name="end" checked={end === "count"} onChange={() => setEnd("count")} />A number of purchases
          </label>
          {end === "count" && (
            <input
              aria-label="Number of purchases"
              type="number"
              required
              min="1"
              max="3000"
              value={installments}
              onChange={(e) => setInstallments(e.target.value)}
            />
          )}
        </fieldset>
        <ErrorNote error={load.error} />
        <Button type="submit" kind="primary" disabled={!fund || load.isPending}>
          {load.isPending ? "Working out the dates…" : "Show purchase dates"}
        </Button>
      </form>
    </Dialog>
  );
}
