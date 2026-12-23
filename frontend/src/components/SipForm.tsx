import { useMutation } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { useState } from "react";
import { type Sip, type SipPlan, type SipPreview, sipsApi } from "../api/sips";
import { today } from "../lib/format";
import { MONTHLY, recurrenceText, repeatOnFor } from "../lib/recurrence";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { FundPicker, type PickedFund } from "./FundPicker";
import { RecurrenceDialog } from "./RecurrenceDialog";
import { countSelected, NO_EDITS, SipDates, toRequest } from "./SipDates";
import { Segments } from "./Segments";
import { type PickedStock, StockPicker } from "./StockPicker";
import { Form, Progress } from "./Form";
import { Dialog, Field } from "./ui";

/** What is already known when a SIP starts from a transaction. */
export type SipStart = {
  fund?: PickedFund;
  stock?: PickedStock;
  amount: string;
  date: string;
  nav: string | null;
  units: string | null;
  account_id: number | null;
};

const STEPS = ["What, how much and how often", "Check the purchase dates"];

const KINDS = [
  { value: "fund", label: "Mutual fund" },
  { value: "stock", label: "Stock or ETF" },
] as const;

type Props = { start?: SipStart; onClose: () => void; onCreated?: (sip: Sip) => void };

/** Two steps: describe the plan, then check the full list of purchase dates before anything is saved. */
export function SipForm({ start: given, onClose, onCreated }: Props) {
  const [kind, setKind] = useState<"fund" | "stock">(given?.stock ? "stock" : "fund");
  const [fund, setFund] = useState<PickedFund | null>(given?.fund ?? null);
  const [stock, setStock] = useState<PickedStock | null>(given?.stock ?? null);
  const [amount, setAmount] = useState(given?.amount ?? "");
  const [start, setStart] = useState(given?.date ?? "");
  const [recurrence, setRecurrence] = useState(MONTHLY);
  const account = useAccountChoice({ start: given?.account_id ?? undefined });
  const [choosing, setChoosing] = useState(false);
  const [preview, setPreview] = useState<SipPreview | null>(null);
  const [edits, setEdits] = useState(NO_EDITS);

  const plan = (): SipPlan => ({
    ...(kind === "stock" ? { symbol: stock!.symbol } : { scheme_code: fund!.scheme_code }),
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
      const isSame = kind === "stock" ? given?.stock?.symbol === stock?.symbol : given?.fund?.scheme_code === fund?.scheme_code;
      const own = given?.date === start && isSame ? given : null;
      setPreview(result);
      const [planned] = result.items;
      const row = own && { ...planned, own_nav: own.nav, own_units: own.amount === amount ? own.units : null };
      setEdits(row && (row.own_nav || row.own_units) ? { ...NO_EDITS, changed: { 0: { planned, row } } } : NO_EDITS);
    },
  });
  const save = useSave(
    () => sipsApi.create({ ...plan(), ...toRequest(edits), account_id: account.id }),
    (sip) => {
      onClose();
      onCreated?.(sip);
    },
    "SIP created",
  );

  if (preview) {
    return (
      <Dialog title="Set up a SIP" onClose={onClose} wide>
        <Form
          submit="Create SIP"
          busyText="Creating…"
          onSubmit={() => save.mutate(undefined)}
          onBack={() => setPreview(null)}
          busy={save.isPending}
          blocked={!countSelected(edits, preview, amount).included && "Include at least one purchase"}
          error={save.error}
        >
          <Progress titles={STEPS} at={1} />
          <SipDates
            name={(kind === "stock" ? stock!.name : fund!.scheme_name) ?? "Fund"}
            plan={plan()}
            preview={preview}
            edits={edits}
            onChange={setEdits}
          />
        </Form>
      </Dialog>
    );
  }

  return (
    <Dialog title="Set up a SIP" onClose={onClose} steady>
      <Form submit="Continue" busyText="Working out the dates…" onSubmit={() => load.mutate()} busy={load.isPending} error={load.error}>
        <Progress titles={STEPS} at={0} />
        <Segments label="Investment" options={KINDS} value={kind} onChange={setKind} />
        {kind === "stock" ? <StockPicker value={stock} onChange={setStock} /> : <FundPicker value={fund} onChange={setFund} />}
        <div className="field-row">
          <Field label="Amount each time (₹)" hint={kind === "stock" && "Buys as many whole shares as it covers"}>
            {(field) => (
              <input
                {...field}
                placeholder="e.g. 5000"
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
      </Form>
      {choosing && <RecurrenceDialog value={recurrence} start={start} onDone={setRecurrence} onClose={() => setChoosing(false)} />}
    </Dialog>
  );
}
