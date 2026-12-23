import type { Id } from "../api/client";
import { Form } from "../components/Form";
import { useQuery } from "@tanstack/react-query";
import { CircleX, Pencil, ShoppingCart, SkipForward, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { PageFilter } from "../api/client";
import {
  type AddedDate,
  type Installment,
  type InstallmentPage,
  type InstallmentChange,
  type InstallmentValues,
  type SipChange,
  type Sip,
  sipsApi,
} from "../api/sips";
import { AddPurchase, InsertButton } from "../components/AddPurchase";
import { useAccountChoice } from "../components/AccountField";
import { BulkBar } from "../components/BulkBar";
import { DueDate } from "../components/DueDate";
import { FindOrderTime } from "../components/FindOrderTime";
import { HoldButton } from "../components/HoldButton";
import { Page } from "../components/Layout";
import { Menu } from "../components/Menu";
import { PriceTimeFields } from "../components/PriceTimeFields";
import { usePages } from "../components/Pager";
import { useSipSize } from "../components/SipSize";
import { SipPerformance } from "../components/SipPerformance";
import { Handoff, useKnown } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Button, Dialog, Ending, ErrorNote, Field, Fold, Title } from "../components/ui";
import { useAccounts } from "../lib/accounts";
import { lowerFirst, longDate, percent, price, rupees, rupeesExact, signedRupees, today, tone, units } from "../lib/format";
import { counted } from "../lib/parts";
import { type PriceTime, priceTimeText } from "../lib/priceTime";
import { roughly, sizeText } from "../lib/sipSize";
import type { Gap } from "../lib/purchasePlace";
import { useSave } from "../lib/useSave";
import { useSelection } from "../lib/useSelection";
import { SIP_CHIP, SIP_STATUS } from "./SipsPage";
import { accountsOutline, of, purchasesOutline, sipOutline, together } from "../lib/outlines";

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

const PARENT = { to: "/sips", label: "SIPs" };

export function SipPage() {
  const { id = "" } = useParams();
  const [dialog, setDialog] = useState<"edit" | "account" | "stop" | "delete" | null>(null);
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
      waiting={!sip.data && "SIP"}
      parent={PARENT}
      actions={
        <>
          {data.status !== "STOPPED" && <Button onClick={() => setDialog("edit")}>Edit</Button>}
          {data.status === "ACTIVE" && (
            <Button onClick={() => change.mutate({ status: "PAUSED" })} disabled={change.isPending}>
              Pause
            </Button>
          )}
          {data.status === "PAUSED" && (
            <Button kind="primary" onClick={() => change.mutate({ status: "ACTIVE" })} disabled={change.isPending}>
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
                {data.account_id !== null && (
                  <>
                    {" "}
                    Paid from <Link to={`/accounts/${data.account_id}`}>{data.account_name}</Link>.
                  </>
                )}
                {data.next_date && (
                  <>
                    {" "}
                    Next purchase <DueDate date={data.next_date} />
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
            </dl>
            {data.posted_count > 0 && <SipPerformance title="Growth of this SIP" valueName="This SIP" sipId={data.id} />}
            <Installments sip={data} />
            <Fold card title={running ? "Stop or delete this SIP" : "Delete this SIP"}>
              <div className="endings">
                {running && (
                  <Ending text="No more purchases are made. What you already bought stays in your portfolio.">
                    <Button onClick={() => setDialog("stop")}>Stop SIP</Button>
                  </Ending>
                )}
                <Ending text="The plan is removed. You choose whether its purchases stay.">
                  <Button kind="danger" onClick={() => setDialog("delete")}>
                    Delete SIP
                  </Button>
                </Ending>
              </div>
            </Fold>
          </>
        )}
      </Handoff>
      {dialog === "edit" && <EditSip sip={data} onClose={() => setDialog(null)} />}
      {dialog === "account" && <PayFrom sip={data} onClose={() => setDialog(null)} />}
      {dialog === "stop" && (
        <Dialog title="Stop this SIP?" onClose={() => setDialog(null)}>
          <p>No more purchases will be made, and it can't be started again. What you already bought stays in your portfolio.</p>
          <ErrorNote error={change.error} />
          <div className="actions dialog-foot">
            <Button onClick={() => setDialog(null)}>Keep it running</Button>
            <HoldButton className="button button-danger" onConfirm={() => change.mutate({ status: "STOPPED" })} disabled={change.isPending}>
              Hold to stop SIP
            </HoldButton>
          </div>
        </Dialog>
      )}
      {dialog === "delete" && <DeleteSip sip={data} onClose={() => setDialog(null)} />}
    </Page>
  );
}

const PAST_TOO = "Purchases since the account's starting date come out of it too";

function EditSip({ sip, onClose }: { sip: Sip; onClose: () => void }) {
  const size = useSipSize(sip.quantity ? { quantity: sip.quantity } : sip, sip.quantity ? "quantity" : "amount");
  const [end, setEnd] = useState(sip.end_date ?? "");
  const saved: PriceTime = { price_at: sip.price_at, price_time: sip.price_time?.slice(0, 5) ?? null };
  const [time, setTime] = useState(saved);
  const [finding, setFinding] = useState(false);
  const isNewTime = time.price_at !== saved.price_at || (time.price_at === "CUSTOM" && time.price_time !== saved.price_time);
  const account = useAccountChoice({ saved: sip.account_id });
  const save = useSave(
    () => {
      const body: SipChange = size.by === "quantity" ? { quantity: size.quantity! } : { amount: size.amount! };
      if (end !== (sip.end_date ?? "")) body.end_date = end || null;
      if (isNewTime) Object.assign(body, time);
      if (account.id !== sip.account_id) body.account_id = account.id;
      return sipsApi.change(sip.id, body);
    },
    onClose,
    "SIP changed",
  );
  return (
    <Dialog title="Edit SIP" onClose={onClose}>
      <Form submit="Save changes" onSubmit={() => save.mutate(undefined)} busy={save.isPending} error={save.error}>
        {size.fields(sip.kind !== "FUND")}
        <p className="hint">A new size applies from the next purchase. Past purchases keep theirs.</p>
        {sip.kind !== "FUND" && (
          <PriceTimeFields
            value={time}
            onChange={setTime}
            onFind={() => setFinding(true)}
            hint="Also changes past purchases, except prices you typed"
          />
        )}
        <Field label="End date" hint="Leave empty to run until you stop it">
          {(field) => <input {...field} type="date" min={today()} value={end} onChange={(e) => setEnd(e.target.value)} />}
        </Field>
        {account.field("Paid from", { hint: sip.account_id === null ? PAST_TOO : "Applies from the next purchase" })}
      </Form>
      {finding && (
        <FindOrderTime
          stock={{ symbol: sip.symbol!, name: sip.name }}
          onFound={(price_time) => setTime({ price_at: "CUSTOM", price_time })}
          onManual={() => setTime(saved)}
          onClose={() => setFinding(false)}
        />
      )}
    </Dialog>
  );
}

/** For a SIP from before there were accounts. */
function PayFrom({ sip, onClose }: { sip: Sip; onClose: () => void }) {
  const account = useAccountChoice({});
  const save = useSave(() => sipsApi.change(sip.id, { account_id: account.id! }), onClose, "Account saved");
  return (
    <Dialog title="Which account pays this SIP?" onClose={onClose} narrow>
      <Form
        submit="Save account"
        onSubmit={() => save.mutate(undefined)}
        busy={save.isPending}
        blocked={account.id === null && "Still needed: the account"}
        error={save.error}
      >
        {account.field("Paid from", { hint: PAST_TOO })}
      </Form>
    </Dialog>
  );
}

function DeleteSip({ sip, onClose }: { sip: Sip; onClose: () => void }) {
  const [withPurchases, setWithPurchases] = useState(false);
  const navigate = useNavigate();
  const remove = useSave(
    () => sipsApi.remove(sip.id, withPurchases),
    () => navigate("/sips"),
    withPurchases ? "SIP and its purchases deleted" : "SIP deleted",
  );
  return (
    <Dialog title="Delete this SIP?" onClose={onClose}>
      <div className="stack">
        <fieldset>
          <legend>Its {sip.posted_count} purchases</legend>
          <label className="choice">
            <input type="radio" name="purchases" checked={!withPurchases} onChange={() => setWithPurchases(false)} />
            Keep them in my portfolio
          </label>
          <label className="choice">
            <input type="radio" name="purchases" checked={withPurchases} onChange={() => setWithPurchases(true)} />
            Delete them too
          </label>
        </fieldset>
        <ErrorNote error={remove.error} />
        <div className="actions dialog-foot">
          <Button onClick={onClose}>Keep SIP</Button>
          <HoldButton className="button button-danger" onConfirm={() => remove.mutate(undefined)} disabled={remove.isPending}>
            Hold to delete SIP
          </HoldButton>
        </div>
      </div>
    </Dialog>
  );
}

const PURCHASES = together({ upcoming: purchasesOutline(true), past: purchasesOutline(false) });

function Installments({ sip }: { sip: Sip }) {
  const load = (upcoming: boolean) => (page: PageFilter) => sipsApi.installments(sip.id, { upcoming, ...page });
  const upcoming = usePages(["installments", sip.id, true], load(true));
  const past = usePages(["installments", sip.id, false], load(false));
  const [editing, setEditing] = useState<Installment | null>(null);
  const [adding, setAdding] = useState<Gap | null>(null);
  const fixed = sip.status === "STOPPED"; // only purchases that were made can still be corrected
  const canChange = (item: Installment) => !fixed || item.status === "POSTED";
  const shown = [...(upcoming.data?.items ?? []), ...(past.data?.items ?? [])];
  const selection = useSelection(shown.filter(canChange).map((item) => item.id));
  const change = useSave(
    (body: InstallmentValues & { ids: Id[] }) => sipsApi.changeInstallments(sip.id, body),
    selection.clear,
    ({ ids, skipped, failed }) => {
      const what = failed ? "marked as not paid" : skipped === undefined ? "changed" : skipped ? "skipped" : "included";
      return `${ids.length} ${ids.length === 1 ? "purchase" : "purchases"} ${what}`;
    },
  );
  const changeSelected = (body: InstallmentValues) => change.mutate({ ids: selection.selected, ...body });
  const add = useSave(
    ({ purchase }: { purchase: AddedDate; place: "here" | "first" | "last" }) => sipsApi.addInstallment(sip.id, purchase),
    () => setAdding(null),
    ({ place }) => (place === "first" ? "Added as the first purchase" : place === "last" ? "Added at the end" : "Purchase added"),
  );

  /** Upcoming purchases run forwards and past ones backwards, so "above" is not always the earlier one. */
  const between = (page: InstallmentPage, forwards: boolean) => (above: Installment | undefined, below: Installment | undefined) => {
    const [earlier, later] = forwards ? [above, below] : [below, above];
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

  const table = (page: InstallmentPage, forwards: boolean) => (
    <Table
      size="small"
      rows={page.items}
      between={between(page, forwards)}
      rowKey={(item) => item.id}
      rowClass={(item) => [isOff(item) ? "off" : "", selection.has(item.id) ? "chosen" : ""].join(" ")}
      columns={[
        {
          label: "Date",
          cell: (item) => (
            <span className="check">
              <input
                type="checkbox"
                aria-label={`Select ${longDate(item.date)}`}
                disabled={!canChange(item)}
                checked={selection.has(item.id)}
                onClick={(event) => selection.toggle(item.id, event)}
                readOnly
              />
              <span>
                {item.status === "SCHEDULED" && sip.status === "ACTIVE" ? <DueDate date={item.date} /> : longDate(item.date)}
                {item.nav_date && item.nav_date !== item.date && !item.nav_is_custom && (
                  <span className="sub">Price of {longDate(item.nav_date)}</span>
                )}
              </span>
            </span>
          ),
          bare: true,
        },
        { label: "Status", brief: "under", cell: (item) => <span className={`chip ${CHIP[item.status]}`}>{STATUS[item.status]}</span> },
        { label: "Amount", brief: "value", cell: (item) => (item.is_estimate ? roughly(item) : rupeesExact(item.amount)), kind: "number" },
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
                    ? { label: "Bring back", icon: Undo2, onSelect: () => change.mutate({ ids: [item.id], skipped: false }) }
                    : { label: "Skip", icon: SkipForward, onSelect: () => change.mutate({ ids: [item.id], skipped: true }) },
                  !isOff(item) &&
                    item.date <= today() && {
                      label: "Bank didn't pay it",
                      icon: CircleX,
                      onSelect: () => change.mutate({ ids: [item.id], failed: true }),
                    },
                ]}
              />
            ),
        },
      ]}
    />
  );
  const both = useMemo(
    () => (upcoming.data && past.data ? { upcoming: upcoming.data, past: past.data } : undefined),
    [upcoming.data, past.data],
  );
  const failed = upcoming.error ?? past.error;
  if (failed) return <ErrorNote error={failed} />;
  return (
    <>
      <Handoff data={both} outline={of(PURCHASES, sip.id)}>
        {(both) =>
          (both.upcoming.total > 0 || both.past.total > 0) && (
            <section className="card">
              <div className="section-head">
                <Title icon={ShoppingCart}>Purchases</Title>
                <label className="check">
                  <input type="checkbox" checked={selection.all} onChange={selection.toggleAll} />
                  Select all shown
                </label>
              </div>
              <BulkBar
                by={sip.quantity ? "quantity" : "amount"}
                count={selection.selected.length}
                busy={change.isPending}
                onSize={(value) => changeSelected(sip.quantity ? { units: value } : { amount: value })}
                onPrice={(nav) => changeSelected({ nav })}
                onSkip={() => changeSelected({ skipped: true })}
                onInclude={() => changeSelected({ skipped: false })}
              />
              <ErrorNote error={change.error} />
              {both.upcoming.total > 0 && (
                <Handoff data={both.upcoming} outline={purchasesOutline(true)}>
                  {(page) => (
                    <>
                      <h3>Upcoming</h3>
                      {table(page, true)}
                      {upcoming.pager}
                    </>
                  )}
                </Handoff>
              )}
              {both.past.total > 0 && (
                <Handoff data={both.past} outline={purchasesOutline(false)}>
                  {(page) => (
                    <>
                      <h3>Past</h3>
                      {table(page, false)}
                      {past.pager}
                    </>
                  )}
                </Handoff>
              )}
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
    units: item.units_are_custom ? String(Number(item.units)) : "",
  };
  const [values, setValues] = useState(given);
  const set = (key: keyof typeof given) => (event: { target: { value: string } }) => {
    const next = { ...values, [key]: event.target.value };
    if ((sip.quantity ? key === "amount" : key !== "units") && values.units === given.units) next.units = ""; // they no longer fit
    setValues(next);
  };
  const save = useSave(
    () => {
      const body: InstallmentChange = {};
      if (values.date !== given.date) body.date = values.date;
      if (values.amount !== given.amount && values.amount) body.amount = values.amount;
      if (values.nav !== given.nav) body.nav = values.nav || null;
      if (values.units !== given.units) body.units = values.units || null;
      if (isOff(item)) body.skipped = false;
      return sipsApi.changeInstallment(sip.id, item.id, body);
    },
    onClose,
    "Purchase changed",
  );
  const changed = isOff(item) || Object.entries(given).some(([key, value]) => values[key as keyof typeof given] !== value);
  const number = { type: "number", inputMode: "decimal" as const };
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
              <input
                {...field}
                placeholder={sip.quantity ? "Worked out" : "e.g. 5000"}
                {...number}
                min="1"
                step="0.01"
                required={!sip.quantity}
                value={values.amount}
                onChange={set("amount")}
              />
            )}
          </Field>
        </div>
        <div className="field-row">
          <Field label="Price per unit (₹)" hint="Leave empty to use the price of that day">
            {(field) => (
              <input
                {...field}
                {...number}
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
              <input
                {...field}
                {...number}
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
