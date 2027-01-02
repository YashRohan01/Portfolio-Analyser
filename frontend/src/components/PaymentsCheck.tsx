import { useState } from "react";
import type { PartOf } from "../api/chat";
import type { Id } from "../api/client";
import { type ChangedPayment, changePayments } from "../api/paymentChanges";
import { typed } from "../api/formStart";
import { counted } from "../lib/parts";
import { UNITS } from "../lib/recurrence";
import { useSave } from "../lib/useSave";
import { Form } from "./Form";
import { WithLogo } from "./Logo";
import { NumberInput } from "./NumberInput";
import { TermsPair, TermsSum } from "./PaymentTerms";
import { Button } from "./ui";

const FEW = 10;
const keyOf = ({ kind, ref }: ChangedPayment) => `${kind} ${ref}`;
const KINDS = { SIP: "SIP", PAYMENT: "recurring payment", EMI: "EMI" } as const;

const nameOfAll = (items: ChangedPayment[]) =>
  items.length && items.every((item) => item.kind === items[0].kind) ? KINDS[items[0].kind] : "payment";

const rhythmOf = ({ after }: ChangedPayment) => `${after.interval_count} ${after.interval_unit}`;
const isPaid = ({ before, after }: ChangedPayment) =>
  before.status === "ACTIVE" && after.status === "ACTIVE" && !!before.amount && !!after.amount && !before.quantity && !after.quantity;

/** What they come to together, if all are paid equally often. */
function Sum({ items, amounts }: { items: ChangedPayment[]; amounts: Record<string, string> }) {
  const [first] = items;
  const fits = (item: ChangedPayment) =>
    isPaid(item) && rhythmOf(item) === rhythmOf(first) && `${item.before.interval_count} ${item.before.interval_unit}` === rhythmOf(first);
  if (items.length < 2 || !items.every(fits)) return null;
  const { interval_count: count, interval_unit: unit } = first.after;
  const { one, many } = UNITS[unit];
  return (
    <TermsSum
      before={items.reduce((sum, item) => sum + Number(item.before.amount), 0)}
      after={items.reduce((sum, item) => sum + Number(amounts[keyOf(item)] ?? item.after.amount), 0)}
      often={count === 1 ? `every ${one}` : `every ${count} ${many}`}
    />
  );
}

type Props = { part: PartOf<"PAYMENTS">; requestId: Id; onDone: (text: string) => void };

/** Every payment that would change, old and new. The user can leave some out, or type another amount. */
export function PaymentsCheck({ part: { changes, notes, left_out: leftOut = [] }, requestId, onDone }: Props) {
  const [chosen, setChosen] = useState(() => changes.filter((item) => item.is_sure).map(keyOf));
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [all, setAll] = useState(changes.length <= FEW + 2);
  const ticked = changes.filter((item) => chosen.includes(keyOf(item)));
  const what = nameOfAll(ticked);
  const said = `${counted(ticked.length, what)} changed`;
  const save = useSave<void, void>(
    () =>
      changePayments(
        ticked.map((item) => ({ ...item.change, ...(amounts[keyOf(item)] && { amount: amounts[keyOf(item)] }) })),
        requestId,
      ),
    () => onDone(said),
    said,
  );
  const shown = all ? changes : changes.slice(0, FEW);
  return (
    <Form
      className="chat-card"
      submit={ticked.length > 1 ? `Confirm ${ticked.length} changes` : "Confirm"}
      onSubmit={() => save.mutate()}
      busy={save.isPending}
      blocked={ticked.length === 0 && "Tick the payments you mean"}
      error={save.error}
    >
      <div>
        <h3 className="found-count">{counted(changes.length, nameOfAll(changes))} found</h3>
        {leftOut.length > 0 && <p className="sub">Stays as it is: {leftOut.join(", ")}</p>}
      </div>
      {notes.length > 0 && (
        <ul className="heard-notes" aria-label="Please check">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      <ul className="paying-list">
        {shown.map((item) => {
          const key = keyOf(item);
          const isOn = chosen.includes(key);
          const canType = isOn && !!item.change.amount;
          return (
            <li key={key} className={isOn ? "paying" : "paying is-off"}>
              <div className="paying-head">
                {changes.length > 1 || !item.is_sure ? (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={isOn}
                      onChange={() => setChosen(isOn ? chosen.filter((other) => other !== key) : [...chosen, key])}
                    />
                    <WithLogo name={item.issuer ?? item.name}>{item.name}</WithLogo>
                  </label>
                ) : (
                  <WithLogo name={item.issuer ?? item.name}>{item.name}</WithLogo>
                )}
              </div>
              <TermsPair
                before={item.before}
                after={item.after}
                kind={item.sip_kind}
                input={
                  canType && (
                    <NumberInput
                      money
                      required
                      min="1"
                      step="0.01"
                      aria-label={`New amount for ${item.name}`}
                      value={amounts[key] ?? typed(item.change.amount) ?? ""}
                      onChange={(event) => setAmounts({ ...amounts, [key]: event.target.value })}
                    />
                  )
                }
              />
            </li>
          );
        })}
      </ul>
      {!all && <Button onClick={() => setAll(true)}>Show {changes.length - FEW} more</Button>}
      <Sum items={ticked} amounts={amounts} />
      {ticked.some((item) => item.kind === "SIP" && item.change.schedule) && (
        <p className="hint">On new dates, upcoming purchases that you skipped or changed go back to normal.</p>
      )}
      <p className="hint">Everything else stays as it is, and so do payments already made.</p>
    </Form>
  );
}
