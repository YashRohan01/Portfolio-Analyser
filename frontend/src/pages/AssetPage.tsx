import type { Id } from "../api/client";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, ClipboardList, List, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { type Asset, type AssetField, type AssetKind, assetsApi, type Entry, type Payment } from "../api/assets";
import type { Paged, PageFilter } from "../api/client";
import { AssetForm, useAssetTypes } from "../components/AssetForm";
import { ClosingForm } from "../components/ClosingForm";
import { DueDate } from "../components/DueDate";
import { EntryForm, entryName } from "../components/EntryForm";
import { GoalsOf } from "../components/GoalStatus";
import { HoldButton } from "../components/HoldButton";
import { Page } from "../components/Layout";
import { OpenLots, Sales } from "../components/Lots";
import { usePages } from "../components/Pager";
import { Performance } from "../components/Performance";
import { hasReceipt } from "../components/ReceiptFields";
import { RowActions } from "../components/RowActions";
import { Handoff, Unknown, useGhost, useKnown } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Totals } from "../components/Totals";
import { Button, Ending, ErrorNote, Fold, Title } from "../components/ui";
import { useAccounts } from "../lib/accounts";
import { INVESTMENT, kindLink } from "../lib/assets";
import { longDate, price, rupees, rupeesExact, today, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { assetEntriesOutline, assetOutline, interestOutline, of as outlineOf, paymentsOutline } from "../lib/outlines";

const PARENT = { to: "/assets", label: "Other assets" };

export function AssetPage() {
  const id = useParams().id!;
  const asset = useQuery({ queryKey: ["asset", id], queryFn: () => assetsApi.get(id) });
  const types = useAssetTypes();
  const [open, setOpen] = useState<"edit" | "close" | "entry" | null>(null);
  const data = useMemo(() => {
    const kind = types.data?.find((item) => item.key === asset.data?.type);
    return asset.data && kind && { asset: asset.data, kind };
  }, [asset.data, types.data]);
  const outline = assetOutline(id);
  const known = useKnown(data, outline);
  const error = asset.error ?? types.error;
  if (error && !data) {
    return (
      <Page title="Asset" parent={PARENT}>
        <ErrorNote error={error} />
      </Page>
    );
  }
  const close = () => setOpen(null);
  const hasEntries = known.kind.entry_kinds.length > 0 && !known.asset.closed_on;
  return (
    <Page
      title={known.asset.name}
      logo={{ name: known.asset.institution ?? known.asset.name }}
      waiting={!data && "Asset"}
      parent={data ? { to: kindLink(data.kind.key), label: data.kind.short } : PARENT}
      actions={
        <>
          <Button onClick={() => setOpen("edit")}>Edit details</Button>
          {hasEntries && (
            <Button kind="primary" onClick={() => setOpen("entry")}>
              <Plus size={16} aria-hidden />
              Add entry
            </Button>
          )}
        </>
      }
    >
      <Handoff data={data} outline={outline} what="the asset">
        {({ asset, kind }) => <Details asset={asset} kind={kind} onClose={() => setOpen("close")} />}
      </Handoff>
      {data && open === "edit" && <AssetForm existing={data.asset} onClose={close} />}
      {data && open === "close" && <ClosingForm asset={data.asset} onClose={close} />}
      {data && open === "entry" && <EntryForm asset={data.asset} kind={data.kind} onClose={close} />}
    </Page>
  );
}

function Details({ asset, kind, onClose }: { asset: Asset; kind: AssetKind; onClose: () => void }) {
  const unit = asset.unit ?? "unit";
  const isOver = !asset.closed_on && !!asset.maturity_date && asset.maturity_date < today() && Number(asset.value) > 0;
  return (
    <>
      {isOver && (
        <p className="notice">
          This matured on {longDate(asset.maturity_date)}.{" "}
          {asset.method === "UNITS"
            ? "Add a sale for the money you received."
            : "Close it at the bottom of this page and record the money you received."}
        </p>
      )}
      {asset.moved_to_id !== null && (
        <p className="notice">
          This is one of your accounts now. <Link to={`/accounts/${asset.moved_to_id}`}>Open the account</Link>
        </p>
      )}
      {kind.retired && !asset.closed_on && <MoveToAccounts asset={asset} />}
      <Totals totals={asset} />
      <GoalsOf assetType={INVESTMENT} refId={asset.id} />
      <section className="card">
        <Title icon={ClipboardList}>Details</Title>
        <dl className="facts">
          <Fact name="Type">{asset.type_name}</Fact>
          {asset.rate !== null && <Fact name="Interest rate">{Number(asset.rate)}% a year</Fact>}
          {asset.units !== null && (
            <Fact name="You hold">
              {units(asset.units)} {unit}s at {price(asset.average_cost)} each
            </Fact>
          )}
          {asset.price !== null && (
            <Fact name={asset.price_is_estimate ? "Estimated price" : "Latest price"}>
              {price(asset.price)} on {longDate(asset.price_date)}
            </Fact>
          )}
          {asset.account_id !== null && <PaidFrom id={asset.account_id} />}
          {asset.start_date && <Fact name="Started">{longDate(asset.start_date)}</Fact>}
          {asset.maturity_date && (
            <Fact name="Matures">
              <DueDate date={asset.maturity_date} verb="Matures" />
            </Fact>
          )}
          {asset.maturity_value !== null && !asset.closed_on && <Fact name="At maturity">{rupees(asset.maturity_value)}</Fact>}
          {asset.closed_on && (
            <Fact name="Closed">
              {longDate(asset.closed_on)} for {rupees(asset.closed_amount)}
            </Fact>
          )}
          {kind.fields
            .filter((field) => !field.opening && !SHOWN.has(field.name) && asset.values[field.name])
            .map((field) => (
              <Fact key={field.name} name={<span className="is-data">{field.label}</span>}>
                {answerText(field, asset.values[field.name]!)}
              </Fact>
            ))}
        </dl>
      </section>
      {asset.yearly_return !== null || Number(asset.value) > 0 ? (
        <Performance title="Growth over time" valueName={asset.type_name} assetType={INVESTMENT} refId={asset.id} />
      ) : null}
      {hasReceipt(kind) && <Interest id={asset.id} />}
      <OpenLots of={`asset-${asset.id}`} load={(page) => assetsApi.lots(asset.id, page)} unit={unit} />
      <Sales of={`asset-${asset.id}`} load={(page) => assetsApi.sales(asset.id, page)} unit={unit} />
      <Money title="Interest and income received" of={["payouts", asset.id]} load={(page) => assetsApi.payouts(asset.id, page)} />
      <Money title="Interest added to the balance" of={["credited", asset.id]} load={(page) => assetsApi.credited(asset.id, page)} />
      <Entries asset={asset} kind={kind} />
      <Endings asset={asset} onClose={onClose} />
    </>
  );
}

/** Savings accounts were an asset before there were accounts. */
function MoveToAccounts({ asset }: { asset: Asset }) {
  const go = useNavigate();
  const move = useSave(assetsApi.moveToAccounts, ({ id }) => go(`/accounts/${id}`), `${asset.name} moved to Accounts`);
  return (
    <>
      <p className="notice">
        Savings accounts are under Accounts now, where you can also add what you spend.{" "}
        <button type="button" className="text-button" disabled={move.isPending} onClick={() => move.mutate(asset.id)}>
          Move it
        </button>
      </p>
      <ErrorNote error={move.error} />
    </>
  );
}

// These have their own line above
const SHOWN = new Set(["name", "rate", "start_date", "maturity_date"]);

function answerText(field: AssetField, value: string): string {
  if (field.kind === "money" || field.kind === "price") return rupeesExact(value);
  if (field.kind === "date" || field.kind === "past_date") return longDate(value);
  if (field.kind === "percent") return `${value}%`;
  return field.options.find((option) => option.value === value)?.label ?? value;
}

function Fact({ name, children }: { name: React.ReactNode; children: React.ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function PaidFrom({ id }: { id: Id }) {
  const accounts = useAccounts();
  const account = accounts.data?.find((item) => item.id === id);
  const isGhost = useGhost();
  if (!account && !accounts.isPending && !isGhost) return null;
  return (
    <Fact name="Paid from">
      <Unknown waiting={!account}>{account ? <Link to={`/accounts/${id}`}>{account.name}</Link> : "Bank account"}</Unknown>
    </Fact>
  );
}

/** Closing and deleting, away from the buttons for everyday use. */
function Endings({ asset, onClose }: { asset: Asset; onClose: () => void }) {
  const go = useNavigate();
  const remove = useSave(assetsApi.remove, undefined, `${asset.name} deleted`);
  const reopen = useSave(assetsApi.reopen, undefined, "Asset reopened");
  const canClose = !asset.closed_on && asset.method !== "UNITS";
  return (
    <Fold card title={asset.closed_on ? "Reopen or delete" : canClose ? "Close or delete" : "Delete"}>
      <ErrorNote error={remove.error ?? reopen.error} />
      <div className="endings">
        {asset.closed_on && asset.moved_to_id === null && (
          <Ending text="Counts it as still running again.">
            <Button onClick={() => reopen.mutate(asset.id)} disabled={reopen.isPending}>
              Reopen
            </Button>
          </Ending>
        )}
        {canClose && (
          <Ending text="For money that came back to you. The history stays.">
            <Button onClick={onClose}>Close or withdraw all</Button>
          </Ending>
        )}
        <Ending text="Removes it with all its entries, for example after a mistake. This can't be undone.">
          <HoldButton
            className="button button-danger"
            disabled={remove.isPending}
            onConfirm={() => remove.mutate(asset.id, { onSuccess: () => go("/assets") })}
          >
            Hold to delete
          </HoldButton>
        </Ending>
      </div>
    </Fold>
  );
}

/** How a bank deposit grows, quarter by quarter, to compare with the bank's own figures. */
function Interest({ id }: { id: Id }) {
  const steps = usePages(["interest", id], (page) => assetsApi.interest(id, page));
  if (steps.error) return <ErrorNote error={steps.error} />;
  return (
    <Handoff data={steps.data} outline={outlineOf(interestOutline, id)}>
      {({ items, total, rules }) =>
        total > 0 && (
          <Fold
            card
            title="How the interest is worked out"
            summary="Every quarter with its days, to compare with your bank"
            remember="interest"
          >
            <Table
              size="medium"
              rows={items}
              rowKey={(step) => step.begin}
              columns={[
                { label: "Period", cell: (step) => `${longDate(step.begin)} to ${longDate(step.end)}`, bare: true },
                { label: "Days", cell: (step) => step.days, kind: "number" },
                { label: "Start", cell: (step) => rupeesExact(step.opening), kind: "number" },
                { label: "Paid in", cell: (step) => rupeesExact(step.added), kind: "number" },
                { label: "Interest", cell: (step) => rupeesExact(step.interest), kind: "number" },
                { label: "End", cell: (step) => rupeesExact(step.closing), kind: "number" },
              ]}
            />
            {steps.pager}
            <p className="hint">{rules}</p>
          </Fold>
        )
      }
    </Handoff>
  );
}

type MoneyProps = { title: string; of: unknown[]; load: (page: PageFilter) => Promise<Paged<Payment>> };

function Money({ title, of, load }: MoneyProps) {
  const rows = usePages(of, load);
  if (rows.error) return <ErrorNote error={rows.error} />;
  return (
    <Handoff data={rows.data} outline={outlineOf(paymentsOutline, ...of)}>
      {({ items, total }) =>
        total > 0 && (
          <section className="card">
            <Title icon={CalendarClock}>{title}</Title>
            <Table
              size="small"
              rows={items.map((row, index) => ({ ...row, index }))}
              rowKey={(row) => row.index}
              columns={[
                { label: "Date", cell: (row) => longDate(row.on), bare: true },
                { label: "Amount", cell: (row) => rupeesExact(row.amount), kind: "number" },
              ]}
            />
            {rows.pager}
          </section>
        )
      }
    </Handoff>
  );
}

function Entries({ asset, kind }: { asset: Asset; kind: AssetKind }) {
  const [editing, setEditing] = useState<Entry | null>(null);
  const remove = useSave((entry: Id) => assetsApi.removeEntry(asset.id, entry), undefined, "Entry deleted");
  const entries = usePages(["entries", asset.id], (page) => assetsApi.entries(asset.id, page));
  if (entries.error) return <ErrorNote error={entries.error} />;
  const unit = asset.unit ?? "unit";
  return (
    <>
      <Handoff data={entries.data} outline={outlineOf(assetEntriesOutline, asset.id)}>
        {({ items, total }) =>
          total > 0 && (
            <section className="card">
              <Title icon={List}>Entries</Title>
              <ErrorNote error={remove.error} />
              <Table
                rows={items}
                rowKey={(item) => item.id}
                columns={[
                  {
                    label: "Date",
                    cell: (item) => (
                      <>
                        {longDate(item.entry_date)}
                        {item.monthly && (
                          <span className="sub">every month {item.until ? `until ${longDate(item.until)}` : "from then on"}</span>
                        )}
                      </>
                    ),
                    bare: true,
                  },
                  {
                    label: "Entry",
                    brief: "under",
                    cell: (item) => (
                      <>
                        {entryName(item.kind, asset.method)}
                        {item.label && <span className="sub">{item.label}</span>}
                      </>
                    ),
                  },
                  {
                    label: "Amount",
                    brief: "value",
                    kind: "number",
                    cell: (item) => {
                      if (item.kind === "RATE") return `${Number(item.rate)}%`;
                      if (item.kind === "VALUE" && item.price) return `${price(item.price)} per ${unit}`;
                      if (!item.quantity) return rupeesExact(item.amount);
                      const sign = item.kind === "BUY" ? 1 : -1;
                      return (
                        <>
                          {rupeesExact(Number(item.quantity) * Number(item.price) + sign * Number(item.charges))}
                          <span className="sub">
                            {units(item.quantity)} at {price(item.price)}
                          </span>
                        </>
                      );
                    },
                  },
                  !asset.closed_on && {
                    label: "Actions",
                    kind: "actions",
                    cell: (item) => (
                      <RowActions
                        of={`the entry of ${longDate(item.entry_date)}`}
                        onEdit={() => setEditing(item)}
                        onDelete={() => remove.mutate(item.id)}
                        busy={remove.isPending}
                      />
                    ),
                  },
                ]}
              />
              {entries.pager}
            </section>
          )
        }
      </Handoff>
      {editing && <EntryForm asset={asset} kind={kind} existing={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
