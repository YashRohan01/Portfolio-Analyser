import type { Id } from "../api/client";
import { useMutation } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { useState } from "react";
import { type Sip, type SipPlan, type SipPreview, sipsApi } from "../api/sips";
import { mayHaveLoad, usualLoad } from "../lib/entryLoad";
import { longDate, today, weekday } from "../lib/format";
import type { PriceTime } from "../lib/priceTime";
import { firstPurchase, MONTHLY, recurrenceText, repeatOnFor } from "../lib/recurrence";
import { repriced } from "../lib/repriced";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { EntryLoadField } from "./EntryLoadField";
import { FindOrderTime } from "./FindOrderTime";
import { FundPicker, type PickedFund } from "./FundPicker";
import { PriceTimeFields } from "./PriceTimeFields";
import { RecurrenceDialog } from "./RecurrenceDialog";
import { countSelected, NO_EDITS, overspent, SipDates, toRequest } from "./SipDates";
import { Segments } from "./Segments";
import { useSipSize } from "./SipSize";
import { MakeSip } from "./MakeSip";
import { type PickedStock, StockPicker } from "./StockPicker";
import { Form, Progress } from "./Form";
import { Dialog, Field } from "./ui";

/** What was filled in when a transaction becomes a SIP. Any of it may still be missing. */
export type SipStart = {
  fund?: PickedFund | null;
  /** Given for a stock or ETF, also before one is picked. */
  stock?: PickedStock | null;
  amount: string;
  date: string;
  nav: string | null;
  /** Of a fund, after stamp duty. */
  invested?: string;
  units: string | null;
  account_id: Id | null;
  charges?: string;
  /** For a stock or ETF. */
  time?: PriceTime;
};

const STEPS = ["What, how much and how often", "Check the purchase dates"];

const KINDS = [
  { value: "fund", label: "Mutual fund" },
  { value: "stock", label: "Stock or ETF" },
] as const;

type Props = {
  start?: SipStart;
  /** Back to a single transaction. */
  onUndo?: () => void;
  onClose: () => void;
  onCreated?: (sip: Sip) => void;
};

/** Two steps: describe the plan, then check the full list of purchase dates before anything is saved. */
export function SipForm({ start: given, onUndo, onClose, onCreated }: Props) {
  const [kind, setKind] = useState<"fund" | "stock">(given && given.stock !== undefined ? "stock" : "fund");
  const [fund, setFund] = useState<PickedFund | null>(given?.fund ?? null);
  const [stock, setStock] = useState<PickedStock | null>(given?.stock ?? null);
  // Shares are bought by number, so that is what goes on
  const size = useSipSize(
    { amount: given?.amount, quantity: given?.units },
    given?.units && (given.stock !== undefined || !given.amount) ? "quantity" : "amount",
  );
  const [start, setStart] = useState(given?.date ?? "");
  const [recurrence, setRecurrence] = useState(MONTHLY);
  const first = firstPurchase(recurrence, start);
  const [time, setTime] = useState<PriceTime>(
    given?.time && (given.time.price_at !== "CUSTOM" || given.time.price_time) ? given.time : { price_at: "OPEN", price_time: null },
  );
  const [typedLoad, setTypedLoad] = useState<string | null>(null);
  const hasLoad = kind === "fund" && mayHaveLoad(first);
  const load = typedLoad ?? usualLoad(fund?.category);
  const account = useAccountChoice({ start: given?.account_id ?? undefined });
  const [choosing, setChoosing] = useState(false);
  const [finding, setFinding] = useState(false);
  const [preview, setPreview] = useState<SipPreview | null>(null);
  const [edits, setEdits] = useState(NO_EDITS);

  const plan = (): SipPlan => ({
    ...(kind === "stock"
      ? { symbol: stock!.symbol, price_at: time.price_at, price_time: time.price_at === "CUSTOM" ? time.price_time : null }
      : { scheme_code: fund!.scheme_code, ...(hasLoad && Number(load) ? { entry_load: load } : {}) }),
    amount: size.amount,
    quantity: size.quantity,
    interval_count: recurrence.count,
    interval_unit: recurrence.unit,
    repeat_on: repeatOnFor(recurrence, first),
    start_date: first,
    end_date: recurrence.end === "date" ? recurrence.endDate : null,
    installment_count: recurrence.end === "count" ? recurrence.times : null,
  });

  /** Another time for the purchases without a typed price, once all their new prices are there. */
  const changeTime = async (price_time: string) => {
    const next: PriceTime = { price_at: "CUSTOM", price_time };
    const nextPlan = { ...plan(), ...next };
    const [first, priced] = await Promise.all([sipsApi.preview(nextPlan), repriced(edits, nextPlan)]);
    setTime(next);
    setPreview(first);
    setEdits(priced);
  };

  const look = useMutation({
    mutationFn: () => sipsApi.preview(plan()),
    onSuccess: (result) => {
      const isSame = kind === "stock" ? given?.stock?.symbol === stock?.symbol : given?.fund?.scheme_code === fund?.scheme_code;
      const own = given?.date === first && result.first.is_past && isSame ? given : null;
      setPreview(result);
      const planned = result.first;
      const row = own && {
        ...planned,
        own_nav: own.nav,
        ...(size.by === "amount" && Number(own.amount) === Number(size.amount)
          ? { own_units: own.units, own_invested: own.invested }
          : { own_units: null }),
      };
      setEdits(row && (row.own_nav || row.own_units || row.own_invested) ? { ...NO_EDITS, changed: { 0: { planned, row } } } : NO_EDITS);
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

  const firstHint =
    first !== start
      ? `The first purchase is then on ${weekday(first)}, ${longDate(first)}`
      : start && start < today()
        ? "Past purchases are added for you"
        : "It can be in the past";

  if (preview) {
    return (
      <Dialog title="Set up a SIP" onClose={onClose} wide>
        <Form
          submit="Create SIP"
          busyText="Creating…"
          onSubmit={() => save.mutate(undefined)}
          onBack={() => setPreview(null)}
          busy={save.isPending}
          blocked={
            (!countSelected(edits, preview, plan()).included && "Include at least one purchase") || overspent(edits, preview, plan())
          }
          error={save.error}
        >
          <Progress titles={STEPS} at={1} />
          <SipDates
            name={(kind === "stock" ? stock!.name : fund!.scheme_name) ?? "Fund"}
            plan={plan()}
            preview={preview}
            edits={edits}
            onChange={setEdits}
            onTime={changeTime}
          />
        </Form>
      </Dialog>
    );
  }

  return (
    <Dialog title="Set up a SIP" onClose={onClose} steady>
      <Form submit="Continue" busyText="Working out the dates…" onSubmit={() => look.mutate()} busy={look.isPending} error={look.error}>
        <Progress titles={STEPS} at={0} />
        {onUndo && <MakeSip checked onChange={onUndo} />}
        <Segments label="Investment" options={KINDS} value={kind} onChange={setKind} />
        {kind === "stock" ? <StockPicker value={stock} onChange={setStock} /> : <FundPicker value={fund} onChange={setFund} />}
        {size.fields(kind === "stock")}
        <div className="field-row">
          <Field label="First purchase" hint={firstHint}>
            {(field) => <input {...field} type="date" required value={start} onChange={(e) => setStart(e.target.value)} />}
          </Field>
          <Field label="Recurrence">
            {(field) => (
              <button {...field} type="button" className="field-button" aria-haspopup="dialog" onClick={() => setChoosing(true)}>
                {recurrenceText(recurrence, start)}
                <Repeat size={16} aria-hidden />
              </button>
            )}
          </Field>
        </div>
        {hasLoad && <EntryLoadField value={load} onChange={setTypedLoad} />}
        {kind === "stock" && <PriceTimeFields value={time} onChange={setTime} onFind={stock ? () => setFinding(true) : undefined} />}
        {account.field("Paid from", { hint: "Each purchase takes its amount out of this account" })}
      </Form>
      {finding && (
        <FindOrderTime
          stock={stock!}
          onFound={(price_time) => setTime({ price_at: "CUSTOM", price_time })}
          onManual={() => setTime({ price_at: "OPEN", price_time: null })}
          onClose={() => setFinding(false)}
        />
      )}
      {choosing && <RecurrenceDialog value={recurrence} start={start} onDone={setRecurrence} onClose={() => setChoosing(false)} />}
    </Dialog>
  );
}
