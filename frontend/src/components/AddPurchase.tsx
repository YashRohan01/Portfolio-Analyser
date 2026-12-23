import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AddedDate } from "../api/sips";
import { longDate, lowerFirst } from "../lib/format";
import { type Gap, gapText, hasRoom, placeOf } from "../lib/purchasePlace";
import { dismiss, toast } from "../lib/toasts";
import { Form } from "./Form";
import { Dialog, Field } from "./ui";

/** The "+" between two purchases. Left out where no date would fit. */
export function InsertButton({ gap, onClick }: { gap: Gap; onClick: () => void }) {
  if (!hasRoom(gap)) return null;
  const place = gap.after ? `after ${longDate(gap.after)}` : `before ${longDate(gap.before)}`;
  return (
    <button type="button" className="insert" aria-label={`Add a purchase ${place}`} title="Add a purchase here" onClick={onClick}>
      <Plus size={14} aria-hidden />
    </button>
  );
}

type Props = {
  gap: Gap;
  amount: string;
  /** Shown once it is refused, for example because the date is taken. */
  error?: unknown;
  busy?: boolean;
  onAdd: (purchase: AddedDate, place: "here" | "first" | "last") => void;
  onClose: () => void;
};

/** One more purchase. Its date has to fit between its neighbours, or be older or newer than all of them. */
export function AddPurchase({ gap, amount, error, busy, onAdd, onClose }: Props) {
  const [values, setValues] = useState({ date: "", amount, nav: "", units: "" });
  // The question is about the date in the box, so it goes away with it
  const question = useRef(0);
  const unask = () => dismiss(question.current);
  useEffect(() => unask, []);
  const set = (key: keyof typeof values) => (event: { target: { value: string } }) => {
    unask();
    setValues({ ...values, [key]: event.target.value });
  };
  const place = values.date ? placeOf(values.date, gap) : null;
  const misfit =
    place === "future"
      ? "A purchase after the last one can't be in the future. Pick today or earlier."
      : place === "elsewhere"
        ? `This date belongs further along the list. Pick one ${lowerFirst(gapText(gap))}.`
        : undefined;
  const add = (where: "here" | "first" | "last") =>
    onAdd(
      {
        date: values.date,
        amount: values.amount,
        ...(values.nav ? { nav: values.nav } : {}),
        ...(values.units ? { units: values.units } : {}),
      },
      where,
    );
  const number = { type: "number", inputMode: "decimal" as const };
  // Outside the page, because the dates may sit in a form and a form can't hold another one
  return createPortal(
    <Dialog title="Add a purchase" onClose={onClose} narrow>
      <Form
        submit={place === "first" ? "Add as the first purchase" : "Add purchase"}
        onSubmit={() => {
          if (place === "last" && gap.before) {
            // It was opened further up, so moving it to the end is the user's choice
            unask();
            question.current = toast("This is later than every other purchase. Put it at the end?", {
              label: "Add at the end",
              run: () => add("last"),
            });
          } else add(place as "here" | "first" | "last");
        }}
        busy={busy}
        error={error}
      >
        <Field label="Date" hint={gapText(gap)}>
          {(field) => <input {...field} type="date" required data-problem={misfit} value={values.date} onChange={set("date")} />}
        </Field>
        {place === "first" && (
          <p className="notice" role="status">
            This is older than every other purchase, so it will be added as the first one.
          </p>
        )}
        <Field label="Amount (₹)">
          {(field) => (
            <input
              {...field}
              placeholder="e.g. 5000"
              {...number}
              min="1"
              step="0.01"
              required
              value={values.amount}
              onChange={set("amount")}
            />
          )}
        </Field>
        <div className="field-row">
          <Field label="Price per unit (₹)">
            {(field) => (
              <input {...field} {...number} min="0.000001" step="0.000001" placeholder="Price that day" value={values.nav} onChange={set("nav")} />
            )}
          </Field>
          <Field label="Units">
            {(field) => (
              <input
                {...field}
                {...number}
                min="0.000001"
                step="0.000001"
                placeholder="Worked out"
                value={values.units}
                onChange={set("units")}
              />
            )}
          </Field>
        </div>
      </Form>
    </Dialog>,
    document.body,
  );
}
