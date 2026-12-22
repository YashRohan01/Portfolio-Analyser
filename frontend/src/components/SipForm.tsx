import { useMutation } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { useState } from "react";
import { type PlannedDate, type SipDetail, type SipPlan, type SipPreview, sipsApi } from "../api/sips";
import { today } from "../lib/format";
import { MONTHLY, recurrenceText, repeatOnFor } from "../lib/recurrence";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { FundPicker, type PickedFund } from "./FundPicker";
import { RecurrenceDialog } from "./RecurrenceDialog";
import { SipDates, toChosenDate } from "./SipDates";
import { Button, Dialog, ErrorNote, Field } from "./ui";

/** What is already known when a SIP starts from a transaction. */
export type SipStart = { fund: PickedFund; amount: string; date: string; nav: string | null; units: string | null; account_id: number | null };

type Props = { start?: SipStart; onClose: () => void; onCreated?: (sip: SipDetail) => void };

/** Two steps: describe the plan, then check the full list of purchase dates before anything is saved. */
export function SipForm({ start: given, onClose, onCreated }: Props) {
  const [fund, setFund] = useState<PickedFund | null>(given?.fund ?? null);
  const [amount, setAmount] = useState(given?.amount ?? "");
  const [start, setStart] = useState(given?.date ?? "");
  const [recurrence, setRecurrence] = useState(MONTHLY);
  const account = useAccountChoice({ start: given?.account_id ?? undefined });
  const [choosing, setChoosing] = useState(false);
  const [preview, setPreview] = useState<SipPreview | null>(null);
  const [dates, setDates] = useState<PlannedDate[]>([]);

  const plan = (): SipPlan => ({
    scheme_code: fund!.scheme_code,
    amount,
    interval_count: recurrence.count,
    interval_unit: recurrence.unit,
    repeat_on: repeatOnFor(recurrence, start),
    start_date: start,
    end_date: recurrence.end === "date" ? recurrence.endDate : null,
    installment_count: recurrence.end === "count" ? recurrence.times : null,
  });

  const load = useMutation({
    mutationFn: () => sipsApi.preview(plan()),
    onSuccess: (result) => {
      const own = given?.date === start && given.fund.scheme_code === fund?.scheme_code ? given : null;
      setPreview(result);
      setDates(
        result.dates.map((item, index) =>
          index === 0 && own ? { ...item, own_nav: own.nav, own_units: own.amount === amount ? own.units : null } : item,
        ),
      );
    },
  });
  const save = useSave(
    () => sipsApi.create({ ...plan(), dates: dates.map(toChosenDate), account_id: account.id }),
    (sip) => {
      onClose();
      onCreated?.(sip);
    },
    "SIP created",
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

  return (
    <Dialog title="Set up a SIP" onClose={onClose} steady>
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
          <Field label="First purchase" hint={start && start < today() ? "Past purchases are added for you" : "It can be in the past"}>
            {(field) => <input {...field} type="date" required value={start} onChange={(e) => setStart(e.target.value)} />}
          </Field>
        </div>
        <Field label="Recurrence">
          {(field) => (
            <button {...field} type="button" className="field-button" aria-haspopup="dialog" onClick={() => setChoosing(true)}>
              {recurrenceText(recurrence, start)}
              <Repeat size={16} aria-hidden />
            </button>
          )}
        </Field>
        {account.field("Paid from", { hint: "Each purchase takes its amount out of this account" })}
        <ErrorNote error={load.error} />
        <Button type="submit" kind="primary" disabled={!fund || load.isPending}>
          {load.isPending ? "Working out the dates…" : "Show purchase dates"}
        </Button>
      </form>
      {choosing && <RecurrenceDialog value={recurrence} start={start} onDone={setRecurrence} onClose={() => setChoosing(false)} />}
    </Dialog>
  );
}
