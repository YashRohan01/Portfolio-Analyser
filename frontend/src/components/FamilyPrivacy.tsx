import { Eye, EyeOff, ListChecks, Users } from "lucide-react";
import { type MouseEvent, type ReactNode, useState } from "react";
import { type Level, privacyApi, type PrivateHolding, type PrivateTransaction } from "../api/family";
import { longDate, rupees, units } from "../lib/format";
import { of, privacyOutline, privateTransactionsOutline } from "../lib/outlines";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { useSave } from "../lib/useSave";
import { useSelection } from "../lib/useSelection";
import { type Choice, Choose } from "./Choose";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { Figure } from "./Totals";
import { Button, Dialog, Empty, ErrorNote, Field, Title } from "./ui";

const LEVELS: Choice<Level>[] = [
  { value: "SHOWN", label: "Shown", sub: "Name and amount" },
  { value: "HIDDEN", label: "Hidden", sub: "The amount counts, without a name" },
  { value: "LEFT_OUT", label: "Left out", sub: "Neither the name nor the amount" },
];
const SAVED: Record<Level, string> = {
  SHOWN: "Your family sees it",
  HIDDEN: "Hidden, and its amount still counts",
  LEFT_OUT: "Hidden, and its amount is left out",
};

const keyOf = (item: PrivateHolding) => `${item.asset_type}:${item.ref}`;

/** What the family sees of each of the user's own investments. */
export function FamilyPrivacy() {
  const [text, setText] = useKept("privacy filter", "");
  const [level, setLevel] = useKept<Level | "">("privacy level", "");
  const filter = { q: useDebounced(text.trim()), level };
  const page = usePages(["family-privacy", filter], (paging) => privacyApi.holdings({ ...filter, ...paging }));
  const items = page.data?.items ?? [];
  const [opened, setOpened] = useState<PrivateHolding | null>(null);
  const selection = useSelection(items.map(keyOf));
  const save = useSave(
    ({ rows, level }: { rows: PrivateHolding[]; level: Level }) => privacyApi.setHoldings(rows, level),
    selection.clear,
    ({ level }) => SAVED[level],
  );
  const now = (item: PrivateHolding) => (save.isPending && save.variables.rows.includes(item) ? save.variables.level : item.level);

  return (
    <>
      <ErrorNote error={page.error} />
      <Handoff data={page.data} outline={of(privacyOutline, filter)} error={page.error} what="what your family sees">
        {(data) =>
          data.held === 0 ? (
            <Empty icon={EyeOff} title="You decide what your family sees">
              <p>As soon as you add a fund, stock, deposit or other asset, you can hide it here. So far you have none.</p>
            </Empty>
          ) : (
            <>
              <dl className="stats">
                <Figure name="Shown" note="Name and amount">
                  {rupees(data.shown)}
                </Figure>
                <Figure name="Hidden" note="Counts as “Private investments”">
                  {rupees(data.hidden)}
                </Figure>
                <Figure name="Left out" note="Only you know about it">
                  {rupees(data.left_out)}
                </Figure>
              </dl>
              <section className="card">
                <div className="section-head">
                  <div>
                    <Title icon={Eye}>What your family sees</Title>
                    <span className="hint">Your own portfolio stays as it is. Only you see these choices.</span>
                  </div>
                  <div className="toolbar">
                    <Field label="Filter by name">
                      {(field) => (
                        <input
                          {...field}
                          type="search"
                          placeholder="e.g. flexi cap"
                          value={text}
                          onChange={(event) => setText(event.target.value)}
                        />
                      )}
                    </Field>
                    <Field label="Which ones">
                      {(field) => (
                        <Choose<Level | "">
                          {...field}
                          value={level}
                          choices={[{ value: "", label: "All" }, ...LEVELS.map(({ value, label }) => ({ value, label }))]}
                          onChange={setLevel}
                        />
                      )}
                    </Field>
                  </div>
                </div>
                <ErrorNote error={save.error} />
                {data.total ? (
                  <>
                    <LevelBar
                      count={selection.selected.length}
                      what="investments"
                      all={selection.all}
                      onAll={selection.toggleAll}
                      busy={save.isPending}
                      onSet={(level) => save.mutate({ rows: items.filter((item) => selection.has(keyOf(item))), level })}
                    />
                    <Table
                      size="medium"
                      rows={data.items}
                      rowKey={keyOf}
                      rowClass={(item) => (selection.has(keyOf(item)) ? "chosen" : "")}
                      columns={[
                        {
                          label: "Name",
                          bare: true,
                          cell: (item) => (
                            <Tick name={item.name} chosen={selection.has(keyOf(item))} onToggle={(event) => selection.toggle(keyOf(item), event)}>
                              <WithLogo name={item.issuer ?? item.name}>
                                {item.name}
                                <span className="sub">
                                  {item.category}
                                  {!item.is_open && ", fully sold"}
                                </span>
                              </WithLogo>
                            </Tick>
                          ),
                        },
                        { label: "Worth", kind: "number", brief: "value", cell: (item) => <Worth item={item} /> },
                        {
                          label: "Your family sees",
                          brief: "under",
                          cell: (item) => (
                            <LevelChoice
                              label={`What your family sees of ${item.name}`}
                              value={now(item)}
                              onChange={(level) => save.mutate({ rows: [item], level })}
                            />
                          ),
                        },
                        {
                          label: "Transactions",
                          cell: (item) =>
                            item.by_transaction ? (
                              <button
                                type="button"
                                className="text-button"
                                aria-label={`Transactions of ${item.name}`}
                                onClick={() => setOpened(item)}
                              >
                                {item.kept_transactions ? `${item.kept_transactions} set apart` : "Choose one by one"}
                              </button>
                            ) : (
                              <span className="soft">Hidden or shown as a whole</span>
                            ),
                        },
                      ]}
                    />
                    {page.pager}
                  </>
                ) : (
                  <div className="stack">
                    <p>None of your {data.held} investments fits. Try fewer letters, or look at all of them.</p>
                    <div>
                      <Button
                        onClick={() => {
                          setText("");
                          setLevel("");
                        }}
                      >
                        Clear the filter
                      </Button>
                    </div>
                  </div>
                )}
              </section>
            </>
          )
        }
      </Handoff>
      {opened && <Transactions holding={opened} onClose={() => setOpened(null)} />}
    </>
  );
}

function LevelChoice({ label, value, onChange }: { label: string; value: Level; onChange: (level: Level) => void }) {
  return <Choose aria-label={label} value={value} choices={LEVELS} onChange={onChange} />;
}

type TickProps = { name: string; chosen: boolean; onToggle: (event: MouseEvent) => void; children: ReactNode };

function Tick({ name, chosen, onToggle, children }: TickProps) {
  return (
    <span className="activity">
      <span className="activity-tick">
        <input type="checkbox" aria-label={`Select ${name}`} checked={chosen} onClick={onToggle} readOnly />
      </span>
      {children}
    </span>
  );
}

type BarProps = { count: number; what: string; all: boolean; onAll: () => void; busy: boolean; onSet: (level: Level) => void };

/** Always in place, so ticking a row moves nothing. */
function LevelBar({ count, what, all, onAll, busy, onSet }: BarProps) {
  const why = count ? undefined : `Tick some ${what} first`;
  return (
    <div className="bulk undo-bar level-bar" role="group" aria-label={`Change several ${what}`}>
      <label className="check">
        <input type="checkbox" checked={all} onChange={onAll} />
        Select all shown
      </label>
      <strong aria-live="polite">{count ? `${count} selected` : `Tick ${what} to change them together`}</strong>
      <Button disabled={!count || busy} title={why} onClick={() => onSet("SHOWN")}>
        Show
      </Button>
      <Button disabled={!count || busy} title={why} onClick={() => onSet("HIDDEN")}>
        Hide
      </Button>
      <Button disabled={!count || busy} title={why} onClick={() => onSet("LEFT_OUT")}>
        Leave out
      </Button>
    </div>
  );
}

const WHAT: Record<PrivateTransaction["what"], string> = {
  BUY: "Bought",
  SELL: "Sold",
  DEPOSIT: "Paid in",
  WITHDRAW: "Taken out",
  INCOME: "Income",
};
const describe = (item: PrivateTransaction) => (item.is_sip && item.what === "BUY" ? "SIP purchase" : WHAT[item.what]);

/** The choice for the whole says "Shown" also when some of its transactions are not. */
function Worth({ item }: { item: PrivateHolding }) {
  const isPart = item.level === "SHOWN" && item.shown !== item.value;
  return (
    <>
      {rupees(item.value)}
      {isPart && <span className="sub">{rupees(item.shown)} shown</span>}
    </>
  );
}

function Transactions({ holding, onClose }: { holding: PrivateHolding; onClose: () => void }) {
  const { asset_type, ref } = holding;
  const page = usePages(["family-privacy-transactions", asset_type, ref], (paging) => privacyApi.transactions({ asset_type, ref, ...paging }));
  const selection = useSelection((page.data?.items ?? []).map((item) => item.id));
  const save = useSave(
    ({ ids, level }: { ids: string[]; level: Level }) => privacyApi.setTransactions(asset_type, ids, level),
    selection.clear,
    ({ level }) => SAVED[level],
  );
  const now = (item: PrivateTransaction) => (save.isPending && save.variables.ids.includes(item.id) ? save.variables.level : item.level);
  return (
    <Dialog title={holding.name} onClose={onClose} wide>
      <div className="stack">
        <p>
          A purchase you hide takes its units and their growth along. A sale you hide takes along what it sold, so nobody sees that you had it.
        </p>
        <ErrorNote error={page.error ?? save.error} />
        <Handoff data={page.data} outline={of(privateTransactionsOutline, asset_type, ref)} error={page.error} what="the transactions">
          {(data) => (
            <div className="stack">
              {data.level !== "SHOWN" && (
                <p className="notice">
                  The whole investment is {data.level === "HIDDEN" ? "hidden" : "left out"}, and the stricter choice counts.{" "}
                  {data.level === "HIDDEN" ? "Here you can still leave out single amounts." : "Show it first to choose single transactions."}
                </p>
              )}
              <LevelBar
                count={selection.selected.length}
                what="transactions"
                all={selection.all}
                onAll={selection.toggleAll}
                busy={save.isPending}
                onSet={(level) => save.mutate({ ids: selection.selected, level })}
              />
              <Table
                size="small"
                rows={data.items}
                rowKey={(item) => item.id}
                rowClass={(item) => (selection.has(item.id) ? "chosen" : "")}
                columns={[
                  {
                    label: "Transaction",
                    bare: true,
                    cell: (item) => (
                      <Tick
                        name={`${describe(item)} on ${longDate(item.on)}`}
                        chosen={selection.has(item.id)}
                        onToggle={(event) => selection.toggle(item.id, event)}
                      >
                        <span>
                          {describe(item)}
                          <span className="sub">
                            {longDate(item.on)}
                            {item.monthly && ", then every month"}
                            {item.label && `, ${item.label}`}
                          </span>
                        </span>
                      </Tick>
                    ),
                  },
                  {
                    label: "Amount",
                    kind: "number",
                    brief: "value",
                    cell: (item) => (
                      <>
                        {rupees(item.amount)}
                        {item.units && <span className="sub">{units(item.units)} units</span>}
                      </>
                    ),
                  },
                  {
                    label: "Your family sees",
                    brief: "under",
                    cell: (item) => (
                      <LevelChoice
                        label={`What your family sees of ${describe(item)} on ${longDate(item.on)}`}
                        value={now(item)}
                        onChange={(level) => save.mutate({ ids: [item.id], level })}
                      />
                    ),
                  },
                ]}
              />
              {page.pager}
            </div>
          )}
        </Handoff>
        <div className="actions">
          <Button kind="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** For somebody without a family yet: they can decide before they start one or accept an invite. */
export function PrivacyBefore() {
  const page = usePages(["family-privacy", { q: "", level: "" }], (paging) => privacyApi.holdings({ q: "", level: "", ...paging }));
  const [open, setOpen] = useState(false);
  if (open) return <FamilyPrivacy />;
  if (!page.data?.held) return null;
  return (
    <section className="card">
      <Title icon={Users}>Decide first what they will see</Title>
      <p>You can hide single investments and transactions before anybody joins, and change it at any time.</p>
      <div>
        <Button onClick={() => setOpen(true)}>
          <ListChecks size={16} aria-hidden />
          Choose what to hide
        </Button>
      </div>
    </section>
  );
}
