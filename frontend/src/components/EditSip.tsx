import { Repeat } from "lucide-react";
import { useState } from "react";
import { type Sip, type SipChange, sipsApi } from "../api/sips";
import { mayHaveLoad } from "../lib/entryLoad";
import { dayAfter, longDate, rupees, today, weekday } from "../lib/format";
import { counted } from "../lib/parts";
import type { PriceTime } from "../lib/priceTime";
import { firstPurchase, MONTHLY, type Recurrence, repeatOnFor, rhythmText, weekdayOf } from "../lib/recurrence";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { EntryLoadField } from "./EntryLoadField";
import { FindOrderTime } from "./FindOrderTime";
import { Form } from "./Form";
import { HoldButton } from "./HoldButton";
import { CheckPayment, isNewTerms, type Shown } from "./PaymentTerms";
import { PriceTimeFields } from "./PriceTimeFields";
import { RecurrenceDialog } from "./RecurrenceDialog";
import { useRemoveLater } from "./RemoveLater";
import { useSipSize } from "./SipSize";
import { Dialog, ErrorNote, Field, Fold } from "./ui";

export const PAST_TOO = "Purchases since the account's starting date come out of it too";

function recurrenceOf(sip: Sip): Recurrence {
  const value = { ...MONTHLY, unit: sip.interval_unit, count: sip.interval_count, repeatOn: sip.repeat_on };
  return { ...value, weekday: sip.interval_unit === "WEEK" ? weekdayOf(value, sip.next_date ?? "") : null };
}

const isSame = (one: Recurrence, other: Recurrence) =>
  one.unit === other.unit && one.count === other.count && one.weekday === other.weekday && one.repeatOn === other.repeatOn;

/** The SIP as it is, for the card with the old and the new payment. */
export const termsOfSip = (sip: Sip): Shown => ({
  amount: sip.amount,
  quantity: sip.quantity,
  frequency: sip.frequency,
  next_date: sip.next_date,
  end_date: sip.end_date,
  account_name: sip.account_name,
  status: sip.status === "FINISHED" ? "ACTIVE" : sip.status,
});

type Props = { sip: Sip; onClose: () => void; onDeleted: () => void };

export function EditSip({ sip, onClose, onDeleted }: Props) {
  const size = useSipSize(sip.quantity ? { quantity: sip.quantity } : sip, sip.quantity ? "quantity" : "amount");
  const [next, setNext] = useState(sip.next_date ?? "");
  const [saved] = useState(() => recurrenceOf(sip));
  const [recurrence, setRecurrence] = useState(saved);
  const [choosing, setChoosing] = useState(false);
  const isNewSchedule = next !== (sip.next_date ?? "") || !isSame(recurrence, saved);
  const first = isNewSchedule ? firstPurchase(recurrence, next) : next;
  const [end, setEnd] = useState(sip.end_date ?? "");
  const isNewEnd = end !== (sip.end_date ?? "");
  const later = useRemoveLater("purchase", sip.id, isNewEnd ? end : null, sipsApi.later);
  const savedTime: PriceTime = { price_at: sip.price_at, price_time: sip.price_time?.slice(0, 5) ?? null };
  const [time, setTime] = useState(savedTime);
  const [finding, setFinding] = useState(false);
  const isNewTime = time.price_at !== savedTime.price_at || (time.price_at === "CUSTOM" && time.price_time !== savedTime.price_time);
  const hasLoad = sip.kind === "FUND" && mayHaveLoad(sip.start_date);
  const [load, setLoad] = useState(String(Number(sip.entry_load ?? 0)));
  const account = useAccountChoice({ saved: sip.account_id });
  const save = useSave(
    () => {
      const body: SipChange = size.by === "quantity" ? { quantity: size.quantity! } : { amount: size.amount! };
      if (isNewSchedule)
        body.schedule = {
          next_date: first,
          interval_count: recurrence.count,
          interval_unit: recurrence.unit,
          repeat_on: repeatOnFor(recurrence, first),
        };
      if (isNewEnd) Object.assign(body, { end_date: end || null }, later.body);
      if (isNewTime) Object.assign(body, time);
      if (hasLoad && Number(load) !== Number(sip.entry_load ?? 0)) body.entry_load = load;
      if (account.id !== sip.account_id) body.account_id = account.id;
      return sipsApi.change(sip.id, body);
    },
    onClose,
    "SIP changed",
  );
  const [checking, setChecking] = useState(false);
  const before = termsOfSip(sip);
  const after: Shown = {
    ...before,
    amount: size.amount,
    quantity: size.quantity,
    frequency: isSame(recurrence, saved) ? sip.frequency : rhythmText(recurrence, first),
    next_date: first && end && first > end ? null : first || null,
    end_date: end || null,
    account_name: account.name,
  };
  const nextHint = first !== next ? `The next purchase is then on ${weekday(first)}, ${longDate(first)}` : "From tomorrow on";
  return (
    <Dialog title="Edit SIP" onClose={onClose}>
      <Form
        submit="Save changes"
        onSubmit={() => (isNewTerms(before, after) ? setChecking(true) : save.mutate(undefined))}
        busy={save.isPending}
        blocked={later.blocked}
        error={checking ? null : save.error}
      >
        {size.fields(sip.kind !== "FUND")}
        <p className="hint">A new size applies from the next purchase. Past purchases keep theirs.</p>
        <div className="field-row">
          <Field label="Next purchase" hint={nextHint}>
            {(field) => (
              <input
                {...field}
                type="date"
                min={dayAfter(today())}
                required={isNewSchedule}
                value={next}
                onChange={(event) => setNext(event.target.value)}
              />
            )}
          </Field>
          <Field label="Recurrence">
            {(field) => (
              <button {...field} type="button" className="field-button" aria-haspopup="dialog" onClick={() => setChoosing(true)}>
                {isSame(recurrence, saved) ? sip.frequency : rhythmText(recurrence, first)}
                <Repeat size={16} aria-hidden />
              </button>
            )}
          </Field>
        </div>
        {isNewSchedule && (
          <p className="hint">Upcoming purchases are planned again, so any you skipped or changed go back to normal. Past ones stay.</p>
        )}
        {sip.kind !== "FUND" && (
          <PriceTimeFields
            value={time}
            onChange={setTime}
            onFind={() => setFinding(true)}
            hint="Also changes past purchases, except prices you typed"
          />
        )}
        {hasLoad && (
          <EntryLoadField value={load} onChange={setLoad} hint=" Also changes past purchases, except prices and units you typed." />
        )}
        <Field label="End date" hint="Leave empty to run until you stop it">
          {(field) => <input {...field} type="date" min={sip.start_date} value={end} onChange={(e) => setEnd(e.target.value)} />}
        </Field>
        {later.field}
        {account.field("Paid from", { hint: sip.account_id === null ? PAST_TOO : "Applies from the next purchase" })}
        <Fold danger title="Delete this SIP">
          <DeleteSip sip={sip} onDeleted={onDeleted} />
        </Fold>
      </Form>
      {checking && (
        <CheckPayment
          name={sip.name ?? "SIP"}
          kind={sip.kind}
          before={before}
          after={after}
          note="Purchases already made stay as they are."
          busy={save.isPending}
          error={save.error}
          onConfirm={() => save.mutate(undefined)}
          onClose={() => setChecking(false)}
        />
      )}
      {finding && (
        <FindOrderTime
          stock={{ symbol: sip.symbol!, name: sip.name }}
          onFound={(price_time) => setTime({ price_at: "CUSTOM", price_time })}
          onManual={() => setTime(savedTime)}
          onClose={() => setFinding(false)}
        />
      )}
      {choosing && (
        <RecurrenceDialog value={recurrence} start={next} onDone={setRecurrence} onClose={() => setChoosing(false)} withoutEnd />
      )}
    </Dialog>
  );
}

/** Its purchases go too, unless the user wants to keep them. */
export function DeleteSip({ sip, onDeleted }: { sip: Sip; onDeleted: () => void }) {
  const [withPurchases, setWithPurchases] = useState(true);
  const bought = sip.posted_count > 0;
  const remove = useSave(
    () => sipsApi.remove(sip.id, withPurchases),
    onDeleted,
    bought && withPurchases ? "SIP and its purchases deleted" : "SIP deleted",
  );
  return (
    <div className="stack">
      {bought && (
        <fieldset>
          <legend>
            {counted(sip.posted_count, "purchase")}, {rupees(sip.invested)} invested
          </legend>
          <label className="choice">
            <input type="radio" name="purchases" checked={withPurchases} onChange={() => setWithPurchases(true)} />
            <span>
              Delete them too
              <span className="sub">
                They leave your portfolio, and their money goes back to your accounts. Anything you bought outside this SIP stays.
              </span>
            </span>
          </label>
          <label className="choice">
            <input type="radio" name="purchases" checked={!withPurchases} onChange={() => setWithPurchases(false)} />
            Keep them in my portfolio
          </label>
        </fieldset>
      )}
      <ErrorNote error={remove.error} />
      <div>
        <HoldButton className="button button-danger" onConfirm={() => remove.mutate(undefined)} disabled={remove.isPending}>
          Hold to delete SIP
        </HoldButton>
      </div>
    </div>
  );
}
