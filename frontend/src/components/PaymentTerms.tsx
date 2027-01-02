import { ArrowRight } from "lucide-react";
import type { ReactNode } from "react";
import type { Terms } from "../api/paymentChanges";
import type { Sip } from "../api/sips";
import { longDate, lowerFirst, rupees, rupeesShort } from "../lib/format";
import { ownedText } from "../lib/sipSize";
import { Form } from "./Form";
import { WithLogo } from "./Logo";
import { HoldButton } from "./HoldButton";
import { Button, Dialog, ErrorNote } from "./ui";

/** An unknown day is left out, such as the next one of a payment that was paused. */
export type Shown = Omit<Terms, "next_date"> & { next_date?: string | null };

const same = (one: string | null, other: string | null) => one === other || (!!one && !!other && Number(one) === Number(other));
const isNewSize = (before: Shown, after: Shown) =>
  !same(before.quantity, after.quantity) || (!after.quantity && !same(before.amount, after.amount));

/** Whether there is anything about the payment itself to look at before saving. */
export const isNewTerms = (before: Shown, after: Shown) =>
  isNewSize(before, after) ||
  (["frequency", "next_date", "end_date", "account_name", "status"] as const).some((name) => before[name] !== after[name]);

function sizeOf({ amount, quantity }: Shown, kind: Sip["kind"]): string {
  if (quantity) return ownedText(kind, quantity);
  return amount ? rupeesShort(amount) : "Nothing";
}

const OFF = { PAUSED: "Paused", STOPPED: "Stopped" } as const;

function Side({ title, terms, other, kind, input }: { title: string; terms: Shown; other: Shown; kind: Sip["kind"]; input?: ReactNode }) {
  const off = terms.status === "ACTIVE" ? null : OFF[terms.status];
  const isNew = <Name extends keyof Shown>(name: Name) => terms[name] !== other[name];
  return (
    <div className="terms-side">
      <span className="terms-when">{title}</span>
      {input || <b>{off ?? sizeOf(terms, kind)}</b>}
      <span>
        {off ? (terms.status === "PAUSED" ? "Nothing is paid until you resume it" : "Nothing more is paid") : lowerFirst(terms.frequency)}
      </span>
      {!off && isNew("next_date") && terms.next_date !== undefined && (
        <span>{terms.next_date ? `Next on ${longDate(terms.next_date)}` : "Nothing left to pay"}</span>
      )}
      {!off && isNew("account_name") && <span>{terms.account_name ? `From ${terms.account_name}` : "From no account"}</span>}
      {!off && isNew("end_date") && <span>{terms.end_date ? `Until ${longDate(terms.end_date)}` : "Until you stop it"}</span>}
    </div>
  );
}

type PairProps = { before: Shown; after: Shown; kind?: Sip["kind"] | null; /** Takes the place of the new amount. */ input?: ReactNode };

/** The old payment beside the new one. What stays the same is left out, except how much and how often. */
export function TermsPair({ before, after, kind, input }: PairProps) {
  return (
    <div className="terms">
      <Side title="Until now" terms={before} other={after} kind={kind ?? "FUND"} />
      <ArrowRight size={18} aria-hidden />
      <Side title="From now on" terms={after} other={before} kind={kind ?? "FUND"} input={input} />
    </div>
  );
}

type CheckProps = {
  name: string;
  issuer?: string | null;
  kind?: Sip["kind"];
  before: Shown;
  after: Shown;
  /** What else to know about it. */
  note?: ReactNode;
  /** For an end that can't be taken back, which has to be held. */
  hold?: string;
  busy: boolean;
  error: unknown;
  onConfirm: () => void;
  onClose: () => void;
};

/** Comes up before every change to a recurring payment: what it was, and what it will be. */
export function CheckPayment({ name, issuer, kind, before, after, note, hold, busy, error, onConfirm, onClose }: CheckProps) {
  const payment = (
    <>
      <article className="paying">
        <WithLogo name={issuer ?? name}>{name}</WithLogo>
        <TermsPair before={before} after={after} kind={kind} />
      </article>
      {note && <p className="hint">{note}</p>}
    </>
  );
  return (
    <Dialog title="Is this right?" onClose={onClose} narrow>
      {hold ? (
        <div className="stack">
          {payment}
          <ErrorNote error={error} />
          <div className="actions dialog-foot">
            <Button onClick={onClose}>Keep it as it is</Button>
            <HoldButton className="button button-danger" onConfirm={onConfirm} disabled={busy}>
              {hold}
            </HoldButton>
          </div>
        </div>
      ) : (
        <Form submit="Confirm" onSubmit={onConfirm} onBack={onClose} busy={busy} error={error}>
          {payment}
        </Form>
      )}
    </Dialog>
  );
}

/** What several payments come to, when all are paid equally often. */
export function TermsSum({ before, after, often }: { before: number; after: number; often: string }) {
  const more = after - before;
  return (
    <p className="terms-sum">
      In all <b>{rupees(before)}</b> becomes <b>{rupees(after)}</b> {often}
      {more !== 0 && `, ${rupees(Math.abs(more))} ${more > 0 ? "more" : "less"}`}.
    </p>
  );
}
