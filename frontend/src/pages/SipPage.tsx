import type { Id } from "../api/client";
import { Form } from "../components/Form";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, CircleX, Pencil, ShoppingCart, SkipForward, Undo2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  type AddedDate,
  type Installment,
  type InstallmentPage,
  type InstallmentChange,
  type InstallmentValues,
  type SipDetail,
  type SipChange,
  type Sip,
  sipsApi,
} from "../api/sips";
import { AddPurchase, InsertButton } from "../components/AddPurchase";
import { useAccountChoice } from "../components/AccountField";
import { DueDate } from "../components/DueDate";
import { DeleteSip, EditSip, PAST_TOO, termsOfSip } from "../components/EditSip";
import { Page } from "../components/Layout";
import { Facts } from "../components/MarketFigures";
import { Menu } from "../components/Menu";
import { PaidAmount } from "../components/PaidAmount";
import { usePages } from "../components/Pager";
import { SipPerformance } from "../components/SipPerformance";
import { CheckPayment } from "../components/PaymentTerms";
import { Handoff, useKnown } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Button, Dialog, Ending, ErrorNote, Field, Fold, Title } from "../components/ui";
import { useAccounts } from "../lib/accounts";
import { lowerFirst, longDate, percent, price, rupees, rupeesExact, signedRupees, today, tone, units } from "../lib/format";
import { counted } from "../lib/parts";
import { priceTimeText } from "../lib/priceTime";
import { ownedText, roughly, sizeText } from "../lib/sipSize";
import { investedOf } from "../lib/stampDuty";
import type { Gap } from "../lib/purchasePlace";
import { useSave } from "../lib/useSave";
import { SIP_CHIP, SIP_STATUS } from "../components/SipList";
import { accountsOutline, of, purchasesOutline, sipOutline } from "../lib/outlines";
import { NumberInput } from "../components/NumberInput";

const STATUS: Record<Installment["status"], string> = {
  POSTED: "Bought",
  SCHEDULED: "Upcoming",
  WAITING: "Waiting for the price",
  SKIPPED: "Skipped",
  FAILED: "Bank didn't pay",
};

const CHIP: Record<Installment["status"], string> = {
  POSTED: "chip-good",
  SCHEDULED: "",
  WAITING: "chip-wait",
  SKIPPED: "",
  FAILED: "chip-bad",
};

/** Nothing was bought, and it can be brought back. */
const isOff = (item: Installment) => item.status === "SKIPPED" || item.status === "FAILED";

/** SIPs are a tab of the portfolio. */
const SIPS = "/portfolio?tab=sips";
const PARENT = { to: SIPS, label: "My portfolio" };

const NEXT = { pause: "PAUSED", resume: "ACTIVE", stop: "STOPPED" } as const;

export function SipPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<"edit" | "account" | "stop" | "pause" | "resume" | null>(null);
  const accounts = useKnown(useAccounts().data, accountsOutline);
  const sip = useQuery({ queryKey: ["sip", id], queryFn: () => sipsApi.get(id) });
  const change = useSave(
    (body: SipChange) => sipsApi.change(id!, body),
    () => setDialog(null),
    (body) => (body.status === "PAUSED" ? "SIP paused" : body.status === "ACTIVE" ? "SIP resumed" : "SIP stopped"),
  );
  const outline = sipOutline(id);
  const data = useKnown(sip.data, outline);
  if (sip.error)
    return (
      <Page title="SIP" parent={PARENT}>
        <ErrorNote error={sip.error} />
      </Page>
    );
  const gain = Number(data.value) - Number(data.invested);
  const running = data.status === "ACTIVE" || data.status === "PAUSED";
  return (
    <Page
      title={data.name ?? "SIP"}
      logo={{ name: data.name ?? "SIP" }}
      waiting={!sip.data && "SIP"}
      parent={PARENT}
      actions={
        <>
          {data.status !== "STOPPED" && <Button onClick={() => setDialog("edit")}>Edit</Button>}
          {data.status === "ACTIVE" && (
            <Button onClick={() => setDialog("pause")} disabled={change.isPending}>
              Pause
            </Button>
          )}
          {data.status === "PAUSED" && (
            <Button kind="primary" onClick={() => setDialog("resume")} disabled={change.isPending}>
              Resume
            </Button>
          )}
        </>
      }
    >
      {!dialog && <ErrorNote error={change.error} />}
      <Handoff data={sip.data} outline={outline} what="the SIP">
        {(data) => (
          <>
            {data.account_id === null && data.status !== "STOPPED" && accounts.some((item) => !item.closed_on) && (
              <p className="notice">
                Which account pays this SIP?{" "}
                <button type="button" className="text-button" onClick={() => setDialog("account")}>
                  Choose it
                </button>
              </p>
            )}
            <section className="card">
              <p>
                <span className={`chip ${SIP_CHIP[data.status]}`}>{SIP_STATUS[data.status]}</span> {sizeText(data)}{" "}
                {lowerFirst(data.frequency)}
                {data.kind !== "FUND" && ` at ${priceTimeText(data)}`}
                {data.quantity && ` (${roughly({ ...data, is_estimate: true })} each time)`} from {longDate(data.start_date)}
                {data.end_date ? ` to ${longDate(data.end_date)}` : " until you stop it"}.
                {data.entry_load &&
                  ` Each unit cost ${Number(data.entry_load)}% more than its NAV until April 2019, the entry load of old SIPs.`}
                {data.account_id !== null && (
                  <>
                    {" "}
                    Paid from <Link to={`/accounts/${data.account_id}`}>{data.account_name}</Link>.
                  </>
                )}
              </p>
            </section>
            {data.warning && data.status === "ACTIVE" && <p className="error-note">{data.warning} Until then, purchases are skipped.</p>}
            <dl className="stats">
              <div>
                <dt>Worth</dt>
                <dd>{rupees(data.value)}</dd>
                <dd>{counted(data.posted_count, "purchase")} so far</dd>
              </div>
              <div>
                <dt>Invested</dt>
                <dd>{rupees(data.invested)}</dd>
              </div>
              <div>
                <dt>Gain</dt>
                <dd className={tone(gain)}>{signedRupees(gain)}</dd>
                {Number(data.invested) > 0 && <dd>{percent(gain / Number(data.invested))} of what you put in</dd>}
              </div>
              <div>
                <dt>You own in total</dt>
                <dd>{ownedText(data.kind, data.held_units)}</dd>
                {data.held_units !== data.units && <dd>{ownedText(data.kind, data.units)} bought by this SIP</dd>}
              </div>
              <div>
                <dt>Current price</dt>
                <dd>{rupeesExact(data.price)}</dd>
                {data.price_date && <dd>On {longDate(data.price_date)}</dd>}
              </div>
              <div>
                <dt>Your average price</dt>
                <dd>{rupeesExact(data.average_price)}</dd>
                <dd>Paid for each {data.kind === "STOCK" ? "share" : "unit"} you own</dd>
              </div>
            </dl>
            <NextPurchase sip={data} />
            {data.posted_count > 0 && <SipPerformance title="Growth of this SIP" valueName="This SIP" sipId={data.id} />}
            <Purchases sip={data} />
            {running && (
              <Fold card title="Stop this SIP">
                <Ending text="No more purchases are made. What you already bought stays in your portfolio.">
                  <Button onClick={() => setDialog("stop")}>Stop SIP</Button>
                </Ending>
              </Fold>
            )}
            {data.status === "STOPPED" && (
              <Fold card danger title="Delete this SIP">
                <DeleteSip sip={data} onDeleted={() => navigate(SIPS)} />
              </Fold>
            )}
          </>
        )}
      </Handoff>
      {dialog === "edit" && <EditSip sip={data} onClose={() => setDialog(null)} onDeleted={() => navigate(SIPS)} />}
      {dialog === "account" && <PayFrom sip={data} onClose={() => setDialog(null)} />}
      {(dialog === "pause" || dialog === "resume" || dialog === "stop") && (
        <CheckPayment
          name={data.name ?? "SIP"}
          kind={data.kind}
          before={termsOfSip(data)}
          after={{ ...termsOfSip(data), status: NEXT[dialog], next_date: undefined }}
          note={
            dialog === "stop"
              ? "It can't be started again. What you already bought stays in your portfolio."
              : dialog === "pause"
                ? "Purchases that fall due meanwhile are skipped."
                : undefined
          }
          hold={dialog === "stop" ? "Hold to stop SIP" : undefined}
          busy={change.isPending}
          error={change.error}
          onConfirm={() => change.mutate({ status: NEXT[dialog] })}
          onClose={() => setDialog(null)}
        />
      )}
    </Page>
  );
}

/** For a SIP from before there were accounts. */
function PayFrom({ sip, onClose }: { sip: Sip; onClose: () => void }) {
  const account = useAccountChoice({});
  const save = useSave(() => sipsApi.change(sip.id, { account_id: account.id! }), onClose, "Account saved");
  const [checking, setChecking] = useState(false);
  return (
    <Dialog title="Which account pays this SIP?" onClose={onClose} narrow>
      <Form
        submit="Save account"
        onSubmit={() => setChecking(true)}
        busy={save.isPending}
        blocked={account.id === null && "Add a bank account first"}
      >
        {account.field("Paid from", { hint: PAST_TOO, required: true })}
      </Form>
      {checking && (
        <CheckPayment
          name={sip.name ?? "SIP"}
          kind={sip.kind}
          before={termsOfSip(sip)}
          after={{ ...termsOfSip(sip), account_name: account.name }}
          busy={save.isPending}
          error={save.error}
          onConfirm={() => save.mutate(undefined)}
          onClose={() => setChecking(false)}
        />
      )}
    </Dialog>
  );
}

const useChange = (sip: Sip) =>
  useSave(
    ({ id, ...body }: InstallmentValues & { id: Id }) => sipsApi.changeInstallments(sip.id, { ids: [id], ...body }),
    undefined,
    ({ skipped, failed }) => `Purchase ${failed ? "marked as not paid" : skipped ? "skipped" : "brought back"}`,
  );

/** Only the one that comes next. The rest follow from the SIP itself. */
function NextPurchase({ sip }: { sip: SipDetail }) {
  const [editing, setEditing] = useState(false);
  const change = useChange(sip);
  const { next_purchase: next, skipped_before: skipped } = sip;
  if (!next && !skipped.length) return null;
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={CalendarClock}>Next purchase</Title>
        {next && (
          <div className="actions">
            <Button onClick={() => change.mutate({ id: next.id, skipped: true })} disabled={change.isPending}>
              Skip this one
            </Button>
            <Button onClick={() => setEditing(true)} disabled={change.isPending}>
              Change it
            </Button>
          </div>
        )}
      </div>
      <ErrorNote error={change.error} />
      {next ? (
        <Facts
          items={[
            { name: "Date", value: <DueDate date={next.date} /> },
            { name: "Amount", value: next.is_estimate ? roughly(next) : rupeesExact(next.amount) },
            next.units !== null && { name: "Units", value: units(next.units) },
            next.nav !== null && { name: "Price", value: rupeesExact(next.nav), note: "Your price" },
          ]}
        />
      ) : (
        <p>Every purchase that was left is skipped.</p>
      )}
      {skipped.map((item) => (
        <p key={item.id} className="hint">
          {longDate(item.date)} is skipped.{" "}
          <button
            type="button"
            className="text-button"
            aria-label={`Bring back ${longDate(item.date)}`}
            disabled={change.isPending}
            onClick={() => change.mutate({ id: item.id, skipped: false })}
          >
            Bring it back
          </button>
        </p>
      ))}
      {next && editing && <EditInstallment sip={sip} item={next} onClose={() => setEditing(false)} />}
    </section>
  );
}

/** What was bought up to today, the newest first. */
function Purchases({ sip }: { sip: Sip }) {
  const past = usePages(["installments", sip.id], (page) => sipsApi.purchases(sip.id, page));
  const [editing, setEditing] = useState<Installment | null>(null);
  const [adding, setAdding] = useState<Gap | null>(null);
  const fixed = sip.status === "STOPPED"; // only purchases that were made can still be corrected
  const canChange = (item: Installment) => !fixed || item.status === "POSTED";
  const change = useChange(sip);
  const add = useSave(
    ({ purchase }: { purchase: AddedDate; place: "here" | "first" | "last" }) => sipsApi.addInstallment(sip.id, purchase),
    () => setAdding(null),
    ({ place }) => (place === "first" ? "Added as the first purchase" : place === "last" ? "Added at the end" : "Purchase added"),
  );

  const between = (page: InstallmentPage) => (later: Installment | undefined, earlier: Installment | undefined) => {
    const gap = {
      after: earlier?.date ?? page.before,
      before: later?.date ?? page.after,
      first: page.first,
      last: page.last,
    };
    if (fixed && gap.after && gap.after >= today()) return null;
    return (
      <InsertButton
        gap={gap}
        onClick={() => {
          add.reset();
          setAdding(gap);
        }}
      />
    );
  };

  const table = (page: InstallmentPage) => (
    <Table
      rows={page.items}
      between={between(page)}
      rowKey={(item) => item.id}
      rowClass={(item) => (isOff(item) ? "off" : "")}
      columns={[
        {
          label: "Date",
          cell: (item) => (
            <>
              {longDate(item.date)}
              {item.nav_date && item.nav_date !== item.date && !item.nav_is_custom && (
                <span className="sub">Price of {longDate(item.nav_date)}</span>
              )}
            </>
          ),
          bare: true,
        },
        { label: "Status", brief: "under", cell: (item) => <span className={`chip ${CHIP[item.status]}`}>{STATUS[item.status]}</span> },
        { label: "Amount", brief: "value", cell: (item) => (item.is_estimate ? roughly(item) : <PaidAmount {...item} />), kind: "number" },
        {
          label: "Price",
          cell: (item) => (
            <>
              {price(item.nav)}
              {item.nav_is_custom && <span className="sub">Your price</span>}
            </>
          ),
          kind: "code",
        },
        { label: "Units", cell: (item) => units(item.units), kind: "code" },
        { label: "Total units", cell: (item) => units(item.held_units), kind: "code" },
        {
          label: "Actions",
          kind: "actions",
          cell: (item) =>
            canChange(item) && (
              <Menu
                label={`Actions for ${longDate(item.date)}`}
                busy={change.isPending}
                items={[
                  { label: "Edit", icon: Pencil, onSelect: () => setEditing(item) },
                  isOff(item)
                    ? { label: "Bring back", icon: Undo2, onSelect: () => change.mutate({ id: item.id, skipped: false }) }
                    : { label: "Skip", icon: SkipForward, onSelect: () => change.mutate({ id: item.id, skipped: true }) },
                  !isOff(item) && {
                    label: "Bank didn't pay it",
                    icon: CircleX,
                    onSelect: () => change.mutate({ id: item.id, failed: true }),
                  },
                ]}
              />
            ),
        },
      ]}
    />
  );
  if (past.error && !past.data) return <ErrorNote error={past.error} />;
  return (
    <>
      <Handoff data={past.data} outline={of(purchasesOutline, sip.id)}>
        {(page) =>
          page.total > 0 && (
            <section className="card">
              <Title icon={ShoppingCart}>Purchases so far</Title>
              <ErrorNote error={past.error ?? change.error} />
              {table(page)}
              {past.pager}
            </section>
          )
        }
      </Handoff>
      {adding && (
        <AddPurchase
          gap={adding}
          amount={sip.quantity ? "" : sip.amount}
          quantity={sip.quantity}
          error={add.error}
          busy={add.isPending}
          onAdd={(purchase, place) => add.mutate({ purchase, place })}
          onClose={() => setAdding(null)}
        />
      )}
      {editing && <EditInstallment sip={sip} item={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function EditInstallment({ sip, item, onClose }: { sip: Sip; item: Installment; onClose: () => void }) {
  const given = {
    date: item.date,
    amount: item.is_estimate ? "" : item.amount,
    nav: item.nav_is_custom ? String(Number(item.nav)) : "",
    invested: item.invested_is_custom ? String(Number(item.invested)) : "",
    units: item.units_are_custom ? String(Number(item.units)) : "",
  };
  const [values, setValues] = useState(given);
  const set = (key: keyof typeof given) => (event: { target: { value: string } }) => {
    const next = { ...values, [key]: event.target.value };
    if ((sip.quantity ? key === "amount" : key !== "units") && values.units === given.units) next.units = ""; // they no longer fit
    if (key === "amount" && values.invested === given.invested) next.invested = "";
    setValues(next);
  };
  // For a new amount or date the server decides on the day of the price, which is this one or just after
  const isAsSaved = values.amount === given.amount && values.date === given.date && !item.invested_is_custom;
  const workedOut = isAsSaved ? item.invested : values.amount && String(investedOf(Number(values.amount), values.date));
  const save = useSave(
    () => {
      const body: InstallmentChange = {};
      if (values.date !== given.date) body.date = values.date;
      if (values.amount !== given.amount && values.amount) body.amount = values.amount;
      if (values.invested !== given.invested) body.invested = values.invested || null;
      if (values.nav !== given.nav) body.nav = values.nav || null;
      if (values.units !== given.units) body.units = values.units || null;
      if (isOff(item)) body.skipped = false;
      return sipsApi.changeInstallment(sip.id, item.id, body);
    },
    onClose,
    "Purchase changed",
  );
  const changed = isOff(item) || Object.entries(given).some(([key, value]) => values[key as keyof typeof given] !== value);
  return (
    <Dialog title="Edit purchase" onClose={onClose}>
      <Form
        submit="Save purchase"
        onSubmit={() => save.mutate(undefined)}
        busy={save.isPending}
        blocked={!changed && "Nothing is changed yet"}
        error={save.error}
      >
        <div className="field-row">
          <Field label="Date">{(field) => <input {...field} type="date" required value={values.date} onChange={set("date")} />}</Field>
          <Field label="Amount (₹)">
            {(field) => (
              <NumberInput
                {...field}
                money
                placeholder={sip.quantity ? "Worked out" : "e.g. 5000"}
                min="1"
                step="0.01"
                required={!sip.quantity}
                value={values.amount}
                onChange={set("amount")}
              />
            )}
          </Field>
        </div>
        {sip.kind === "FUND" && (
          <Field label="Invested after stamp duty (₹)" hint="Leave empty to work it out, or type what your statement shows">
            {(field) => (
              <NumberInput
                {...field}
                money
                min="0.01"
                max={values.amount || undefined}
                step="0.01"
                placeholder={workedOut ? String(Number(workedOut)) : "Worked out"}
                value={values.invested}
                onChange={set("invested")}
              />
            )}
          </Field>
        )}
        <div className="field-row">
          <Field label="Price per unit (₹)" hint="Leave empty to use the price of that day">
            {(field) => (
              <NumberInput
                {...field}
                money
                min="0.000001"
                step="0.000001"
                placeholder={item.nav && !item.nav_is_custom ? String(Number(item.nav)) : "Price of that day"}
                value={values.nav}
                onChange={set("nav")}
              />
            )}
          </Field>
          <Field label="Units" hint="Leave empty to work them out">
            {(field) => (
              <NumberInput
                {...field}
                min="0.000001"
                step="0.000001"
                placeholder={item.units && !item.units_are_custom ? String(Number(item.units)) : "Worked out"}
                value={values.units}
                onChange={set("units")}
              />
            )}
          </Field>
        </div>
      </Form>
    </Dialog>
  );
}
