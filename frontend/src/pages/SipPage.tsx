import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { type Installment, type SipChange, type SipDetail, sipsApi } from "../api/sips";
import { DueDate } from "../components/DueDate";
import { Page } from "../components/Layout";
import { SipPerformance } from "../components/SipPerformance";
import { Table } from "../components/Table";
import { Button, Dialog, ErrorNote, Field, Loading } from "../components/ui";
import { longDate, price, rupees, rupeesExact, signedRupees, today, tone, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { SIP_CHIP, SIP_STATUS } from "./SipsPage";

const STATUS: Record<Installment["status"], string> = {
  POSTED: "Bought",
  SCHEDULED: "Upcoming",
  WAITING: "Waiting for NAV",
  SKIPPED: "Skipped",
};

const CHIP: Record<Installment["status"], string> = { POSTED: "chip-good", SCHEDULED: "", WAITING: "chip-wait", SKIPPED: "" };

export function SipPage() {
  const { id = "" } = useParams();
  const [dialog, setDialog] = useState<"edit" | "stop" | "delete" | null>(null);
  const sip = useQuery({ queryKey: ["sip", id], queryFn: () => sipsApi.get(id) });
  const change = useSave(
    (body: SipChange) => sipsApi.change(Number(id), body),
    () => setDialog(null),
  );
  if (sip.error)
    return (
      <Page title="SIP">
        <ErrorNote error={sip.error} />
      </Page>
    );
  if (!sip.data)
    return (
      <Page title="SIP">
        <Loading what="this SIP" />
      </Page>
    );
  const data = sip.data;
  const gain = Number(data.value) - Number(data.invested);
  const running = data.status === "ACTIVE" || data.status === "PAUSED";
  return (
    <Page
      title={data.scheme_name ?? "SIP"}
      parent={{ to: "/sips", label: "SIPs" }}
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
          {running && <Button onClick={() => setDialog("stop")}>Stop</Button>}
          <Button kind="danger" onClick={() => setDialog("delete")}>
            Delete
          </Button>
        </>
      }
    >
      {!dialog && <ErrorNote error={change.error} />}
      <section className="card">
        <p>
          <span className={`chip ${SIP_CHIP[data.status]}`}>{SIP_STATUS[data.status]}</span> {rupees(data.amount)}{" "}
          {data.frequency.toLowerCase()} from {longDate(data.start_date)}
          {data.end_date ? ` to ${longDate(data.end_date)}` : " until you stop it"}.
          {data.next_date && (
            <>
              {" "}
              Next purchase <DueDate date={data.next_date} />
            </>
          )}
        </p>
        <dl className="totals">
          <div>
            <dt>Invested</dt>
            <dd>{rupees(data.invested)}</dd>
          </div>
          <div>
            <dt>Worth</dt>
            <dd>{rupees(data.value)}</dd>
          </div>
          <div>
            <dt>Gain</dt>
            <dd className={tone(gain)}>{signedRupees(gain)}</dd>
          </div>
        </dl>
      </section>
      {data.posted_count > 0 && <SipPerformance title="Growth of this SIP" valueName="This SIP" sipId={data.id} />}
      <Installments sip={data} />
      {dialog === "edit" && <EditSip sip={data} onClose={() => setDialog(null)} />}
      {dialog === "stop" && (
        <Dialog title="Stop this SIP?" onClose={() => setDialog(null)}>
          <p>No more purchases will be made, and it can't be started again. What you already bought stays in your portfolio.</p>
          <ErrorNote error={change.error} />
          <div className="actions dialog-foot">
            <Button kind="danger" onClick={() => change.mutate({ status: "STOPPED" })} disabled={change.isPending}>
              Stop SIP
            </Button>
          </div>
        </Dialog>
      )}
      {dialog === "delete" && <DeleteSip sip={data} onClose={() => setDialog(null)} />}
    </Page>
  );
}

function EditSip({ sip, onClose }: { sip: SipDetail; onClose: () => void }) {
  const [amount, setAmount] = useState(sip.amount);
  const [end, setEnd] = useState(sip.end_date ?? "");
  const save = useSave(() => {
    const body: SipChange = { amount };
    if (end !== (sip.end_date ?? "")) body.end_date = end || null;
    return sipsApi.change(sip.id, body);
  }, onClose);
  return (
    <Dialog title="Edit SIP" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Amount each time (₹)" hint="Applies from the next purchase. Past purchases keep their amount.">
          {(field) => (
            <input {...field} type="number" min="1" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          )}
        </Field>
        <Field label="End date" hint="Leave empty to run until you stop it">
          {(field) => <input {...field} type="date" min={today()} value={end} onChange={(e) => setEnd(e.target.value)} />}
        </Field>
        <ErrorNote error={save.error} />
        <Button type="submit" kind="primary" disabled={save.isPending}>
          Save changes
        </Button>
      </form>
    </Dialog>
  );
}

function DeleteSip({ sip, onClose }: { sip: SipDetail; onClose: () => void }) {
  const [withPurchases, setWithPurchases] = useState(false);
  const navigate = useNavigate();
  const remove = useSave(
    () => sipsApi.remove(sip.id, withPurchases),
    () => navigate("/sips"),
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
        <div className="actions">
          <Button kind="danger" onClick={() => remove.mutate(undefined)} disabled={remove.isPending}>
            Delete SIP
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

const SHOWN = 24;

function Installments({ sip }: { sip: SipDetail }) {
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState<Installment | null>(null);
  const skip = useSave(({ id, skipped }: { id: number; skipped: boolean }) => sipsApi.changeInstallment(sip.id, id, { skipped }));
  const fixed = sip.status === "STOPPED";
  const upcoming = sip.installments.filter((item) => item.date > today());
  const past = sip.installments.filter((item) => item.date <= today()).reverse();
  const shownPast = all ? past : past.slice(0, SHOWN);

  const table = (rows: Installment[]) => (
    <Table
      size="small"
      rows={rows}
      rowKey={(item) => item.id}
      rowClass={(item) => (item.status === "SKIPPED" ? "off" : "")}
      columns={[
        {
          label: "Date",
          cell: (item) => (
            <>
              {item.status === "SCHEDULED" && sip.status === "ACTIVE" ? <DueDate date={item.date} /> : longDate(item.date)}
              {item.nav_date && item.nav_date !== item.date && <span className="sub">NAV of {longDate(item.nav_date)}</span>}
            </>
          ),
          bare: true,
        },
        { label: "Status", cell: (item) => <span className={`chip ${CHIP[item.status]}`}>{STATUS[item.status]}</span> },
        { label: "Amount", cell: (item) => rupeesExact(item.amount), kind: "number" },
        { label: "NAV", cell: (item) => price(item.nav), kind: "code" },
        { label: "Units", cell: (item) => units(item.units), kind: "code" },
        {
          label: "Actions",
          kind: "actions",
          cell: (item) => (
            <>
              {!fixed && (
                <Button kind="quiet" onClick={() => setEditing(item)}>
                  Edit
                </Button>
              )}
              {item.status !== "SKIPPED" && (
                <Button kind="quiet" disabled={skip.isPending} onClick={() => skip.mutate({ id: item.id, skipped: true })}>
                  Skip
                </Button>
              )}
              {item.status === "SKIPPED" && !fixed && (
                <Button kind="quiet" disabled={skip.isPending} onClick={() => skip.mutate({ id: item.id, skipped: false })}>
                  Bring back
                </Button>
              )}
            </>
          ),
        },
      ]}
    />
  );
  return (
    <>
      <ErrorNote error={skip.error} />
      {upcoming.length > 0 && (
        <section className="card">
          <h2>Upcoming purchases</h2>
          {table(upcoming.slice(0, 12))}
          {upcoming.length > 12 && <p className="hint">Showing the next 12 of {upcoming.length}.</p>}
        </section>
      )}
      {past.length > 0 && (
        <section className="card">
          <h2>Past purchases</h2>
          {table(shownPast)}
          {past.length > shownPast.length && (
            <div>
              <Button onClick={() => setAll(true)}>Show all {past.length}</Button>
            </div>
          )}
        </section>
      )}
      {editing && <EditInstallment sip={sip} item={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function EditInstallment({ sip, item, onClose }: { sip: SipDetail; item: Installment; onClose: () => void }) {
  const [date, setDate] = useState(item.date);
  const [amount, setAmount] = useState(item.amount);
  const save = useSave(() => {
    const body = { date, ...(amount === item.amount ? {} : { amount }), skipped: false };
    return sipsApi.changeInstallment(sip.id, item.id, body);
  }, onClose);
  return (
    <Dialog title="Edit purchase" onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Date" hint="Its NAV and units are worked out again">
          {(field) => <input {...field} type="date" required value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label="Amount (₹)">
          {(field) => (
            <input {...field} type="number" min="1" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          )}
        </Field>
        <ErrorNote error={save.error} />
        <Button type="submit" kind="primary" disabled={save.isPending}>
          Save purchase
        </Button>
      </form>
    </Dialog>
  );
}
