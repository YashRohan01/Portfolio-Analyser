import { useQuery } from "@tanstack/react-query";
import { CircleCheck, ListChecks } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { PAGE } from "../api/client";
import { type Part, type PrintedLine, type StatementGroup, type StatementImport, statementsApi } from "../api/statements";
import { AccountName } from "../components/AccountCards";
import { Form } from "../components/Form";
import { HoldButton } from "../components/HoldButton";
import { CategoryMark } from "../components/CategoryChoices";
import { Page } from "../components/Layout";
import { usePages } from "../components/Pager";
import { Segments } from "../components/Segments";
import { Handoff, useKnown } from "../components/Skeleton";
import { DuplicateWarning, StatementDuplicates } from "../components/StatementDuplicates";
import { StatementQuestion } from "../components/StatementQuestion";
import { Table } from "../components/Table";
import { Button, Dialog, Ending, ErrorNote, Fold, Title } from "../components/ui";
import { useAccounts } from "../lib/accounts";
import { longDate, rupees, rupeesExact } from "../lib/format";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { useSave } from "../lib/useSave";
import { type Answer, type Asked, type Unsaved, useIsSorting, useSorting } from "../lib/useSorting";
import { periodOf } from "./StatementsPage";
import { groupsOutline, importOutline, linesOutline, of } from "../lib/outlines";

const PARENT = { to: "/statements", label: "Statements" };

export function StatementPage() {
  const id = useParams().id!;
  const found = useQuery({ queryKey: ["statement-import", id], queryFn: () => statementsApi.get(id) });
  const [saving, setSaving] = useState(false);
  const go = useNavigate();
  // Someone who just gave the file is asked about duplicates at once
  const isNew = !!useLocation().state?.isNew;
  const [checking, setChecking] = useState(isNew);
  const outline = importOutline(id);
  const known = useKnown(found.data, outline);
  if (found.error && !found.data) {
    return (
      <Page title="Statement" parent={PARENT}>
        <ErrorNote error={found.error} />
      </Page>
    );
  }
  const toAdd = known.counts.ASK + known.counts.SORTED;
  return (
    <Page
      key={id}
      title={periodOf(known)}
      waiting={!found.data && "Statement"}
      lead={
        <>
          <AccountName id={known.account_id} name={known.account_name} />, {known.file_name}
        </>
      }
      parent={PARENT}
      actions={
        known.status === "REVIEW" ? (
          <Button kind="primary" onClick={() => setSaving(true)}>
            {!found.data ? "Add transactions" : toAdd ? `Add ${counted(toAdd, "transaction")}` : "Finish"}
          </Button>
        ) : undefined
      }
    >
      <Handoff data={found.data} outline={outline} what="the statement">
        {(statement) => (
          <>
            <Checks statement={statement} />
            <Overlap statement={statement} />
            <DuplicateWarning statement={statement} onOpen={() => setChecking(true)} />
            <Sums statement={statement} toAdd={toAdd} />
            <Lines statement={statement} />
            <Throwing statement={statement} />
          </>
        )}
      </Handoff>
      {checking && found.data?.status === "REVIEW" && found.data.duplicates > 0 && (
        <StatementDuplicates
          statement={found.data}
          onClose={() => {
            setChecking(false);
            if (isNew) go(".", { replace: true, state: null }); // loading the page again doesn't ask again
          }}
        />
      )}
      {saving && found.data && <SaveForm statement={found.data} toAdd={toAdd} onClose={() => setSaving(false)} />}
    </Page>
  );
}

function Sums({ statement, toAdd }: { statement: StatementImport; toAdd: number }) {
  const inReview = statement.status === "REVIEW";
  return (
    <dl className="stats">
      <div>
        <dt>Money out</dt>
        <dd className="down">{rupees(statement.money_out)}</dd>
      </div>
      <div>
        <dt>Money in</dt>
        <dd className="up">{rupees(statement.money_in)}</dd>
      </div>
      <div>
        <dt>{inReview ? "Still to sort" : "Added"}</dt>
        <dd>{inReview ? counted(statement.asks, "payee") : counted(toAdd, "transaction")}</dd>
        <dd>Out of {counted(statement.lines, "line")} in the statement</dd>
      </div>
    </dl>
  );
}

/** Whether the file was read completely, and whether it is the right one. */
function Checks({ statement }: { statement: StatementImport }) {
  const { account_name: name, breaks, unread, status } = statement;
  const differs = statement.kosh_balance !== null && Number(statement.kosh_balance) !== Number(statement.closing_balance);
  const problems = [
    status === "REVIEW" &&
      statement.names_account === false &&
      `The last 4 digits of ${name} aren't in this file. Check that it is a statement of this account.`,
    breaks > 0 &&
      `The balance your bank prints doesn't follow in ${counted(breaks, "place")}, so a line may be missing. Compare the totals below with the statement.`,
    unread > 0 && `${counted(unread, "line")} couldn't be read. Add ${unread === 1 ? "it" : "them"} by hand.`,
    differs &&
      `On ${longDate(statement.until)} your bank shows ${rupeesExact(statement.closing_balance)} and Kosh ${rupeesExact(statement.kosh_balance)}. ` +
        "Look for something that is missing or was added twice, or correct the balance on the page of the account.",
  ].filter((text): text is string => !!text);
  if (problems.length) {
    return (
      <div className="notice stack" role="status">
        {problems.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </div>
    );
  }
  if (!statement.has_balance) return null;
  return (
    <p className="check-good">
      <CircleCheck size={18} aria-hidden />
      Every line was read, and together they add up to the balance your bank prints.
    </p>
  );
}

/** Said when another statement of the account has some of the same days. */
function Overlap({ statement }: { statement: StatementImport }) {
  const count = statement.counts.IMPORTED;
  if (!count) return null;
  return (
    <p className="check-good">
      <CircleCheck size={18} aria-hidden />
      {counted(count, "transaction")} came with another statement already. {count === 1 ? "It is" : "They are"} counted only once.
    </p>
  );
}

const PARTS: { value: Part; label: string; about: string; empty: string }[] = [
  {
    value: "ASK",
    label: "To sort",
    about: "Kosh doesn't know what these were for. Answer the ones you want, and leave the rest open.",
    empty: "Nothing left to sort. Look through the others, then add them all with the button at the top.",
  },
  {
    value: "SORTED",
    label: "Sorted",
    about: "From your earlier answers, your rules and the list of known merchants.",
    empty: "Nothing is sorted yet.",
  },
  {
    value: "KNOWN",
    label: "Duplicates",
    about: "Kosh has a transaction with the same date and amount already. These aren't added a second time.",
    empty: "No duplicates are left out.",
  },
  {
    value: "IMPORTED",
    label: "In another statement",
    about: "Another statement of this account has these too. They are counted only once.",
    empty: "No other statement has these days.",
  },
  { value: "LEFT_OUT", label: "Left out", about: "These don't come into Kosh.", empty: "Nothing is left out." },
];

const OPEN: (typeof PARTS)[number] = {
  value: "ASK",
  label: "Without a category",
  about: "These were added without a category. Choose one on the page of the account or under Spending.",
  empty: "Everything that was added has a category.",
};

const idOf = (group: StatementGroup) => `${group.key} ${group.is_in}`;

function Lines({ statement }: { statement: StatementImport }) {
  const inReview = statement.status === "REVIEW";
  const [kept, setPart] = useKept<Part | "ALL">("part", "ALL");
  const hasOverlap = statement.counts.IMPORTED > 0;
  const part = kept === "IMPORTED" && !hasOverlap ? "ALL" : kept;
  const [open, setOpen] = useState<Open | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]); // answered ones too, until the list is loaded again
  const [failed, setFailed] = useState<Open[]>([]);
  const go = useNavigate();
  const save = useSorting(
    statement.id,
    (asked, unsaved) => {
      const again = { ...asked, unsaved };
      setFailed((others) => [...others, again]);
      setOpen((now) => now ?? again); // otherwise it comes after the question that is open
    },
    () => go(`/statements/${statement.id}`),
  );
  const asks = useQuery({
    queryKey: ["statement-asks", statement.id],
    queryFn: () => statementsApi.groups(statement.id, { part: "ASK", limit: PAGE, offset: 0 }),
    enabled: inReview,
  });
  const toAsk = asks.data?.items ?? [];
  const canSort = inReview && (asks.data ? toAsk.length : statement.asks) > 1;
  // Once it is saved there is nothing to do here any more
  const parts = PARTS.filter((item) => item.value !== "IMPORTED" || hasOverlap).map((item) =>
    item.value === "ASK" && !inReview ? OPEN : item,
  );
  const all = { value: "ALL" as const, label: "All", count: statement.lines };
  const options = [all, ...parts.map((item) => ({ ...item, count: statement.counts[item.value] }))];

  const after = (from: Open) => {
    const again = failed.find((item) => idOf(item.group) !== idOf(from.group));
    if (again) return again;
    const done = [...skipped, idOf(from.group)];
    const next = from.part === "ASK" ? toAsk.find((item) => !done.includes(idOf(item))) : undefined;
    return next && { group: next, part: "ASK" as const };
  };
  const leave = (from: Open) => {
    setSkipped([...skipped, idOf(from.group)]);
    setFailed((others) => others.filter((item) => idOf(item.group) !== idOf(from.group)));
    setOpen(after(from) ?? null);
  };
  const close = () => {
    setFailed([]);
    setOpen(null);
  };
  const start = (from: Open) => {
    setSkipped([]);
    setFailed([]);
    setOpen(from);
  };

  return (
    <section className="card">
      <div className="section-head">
        <Title icon={ListChecks}>Transactions</Title>
        {(part === "ALL" || part === "ASK") && canSort && (
          <Button
            disabled={!toAsk.length}
            title={toAsk.length ? undefined : "The payees are still loading"}
            onClick={() => start({ group: toAsk[0], part: "ASK" })}
          >
            Sort one by one
          </Button>
        )}
      </div>
      <Segments
        tabs
        label="Part of the statement"
        value={part}
        onChange={setPart}
        options={options.map((item) => ({
          value: item.value,
          label: (
            <>
              {item.label} <span className="count">{item.count}</span>
            </>
          ),
        }))}
      />
      <ErrorNote error={asks.error} />
      {part === "ALL" ? (
        <Everything statement={statement} onOpen={start} />
      ) : (
        <Groups statement={statement} about={parts.find((item) => item.value === part)!} onOpen={start} />
      )}
      {open && (
        <StatementQuestion
          key={idOf(open.group)}
          statement={statement}
          group={open.group}
          part={open.part}
          hasNext={!!after(open)}
          unsaved={open.unsaved}
          onAnswer={(answer: Answer) => {
            save(open, answer);
            leave(open);
          }}
          onDone={() => leave(open)}
          onClose={close}
        />
      )}
    </section>
  );
}

/** What a question is about, and where it was found. */
type Open = Asked & { unsaved?: Unsaved };
type ListProps = { statement: StatementImport; onOpen: (open: Open) => void };

const amountOf = (value: string, isIn: boolean) => `${isIn ? "+" : "−"}${rupeesExact(Math.abs(Number(value)))}`;
const toneOf = (isIn: boolean) => (isIn ? "up" : "down");

/** Every line in the order of the statement, so that the two can be compared. */
function Everything({ statement, onOpen }: ListProps) {
  const inReview = statement.status === "REVIEW";
  const page = usePages(["statement-all", statement.id], (filter) => statementsApi.all(statement.id, filter));
  const isOpen = (line: PrintedLine) => inReview && line.part === "ASK";
  return (
    <>
      <ErrorNote error={page.error} />
      <Handoff data={page.data} outline={of(linesOutline, statement.id)} error={page.error}>
        {({ items: rows }) => (
          <>
            <p className="hint">
              In the order of your statement, the earliest first.
              {inReview && statement.counts.ASK > 0 && " The highlighted ones still need sorting."}
            </p>
            {rows.length > 0 && (
              <Table
                size="large"
                rows={rows}
                rowKey={(line) => line.id}
                rowClass={(line) => (isOpen(line) ? "wants" : "")}
                columns={[
                  { label: "Date", brief: "under", cell: (line) => <span className="one-line">{longDate(line.line_date)}</span> },
                  {
                    label: "Payee",
                    bare: true,
                    cell: (line) => (
                      <>
                        {line.payee ?? "No name given"}
                        <span className="sub bank-text">{line.description}</span>
                        {line.note && <span className="sub">Note: {line.note}</span>}
                      </>
                    ),
                  },
                  {
                    label: "Amount",
                    brief: "value",
                    kind: "number",
                    tone: (line) => toneOf(line.group.is_in),
                    cell: (line) => amountOf(line.amount, line.group.is_in),
                  },
                  rows.some((line) => line.balance !== null) && {
                    label: "Balance",
                    kind: "number",
                    cell: (line) => (line.balance === null ? "" : rupeesExact(line.balance)),
                  },
                  { label: "Counts as", cell: (line) => <LineState line={line} isOpen={isOpen(line)} /> },
                  inReview && {
                    label: "Actions",
                    brief: "under",
                    kind: "actions",
                    cell: (line) =>
                      (line.part === "ASK" || line.part === "SORTED") && (
                        <Button
                          aria-label={`${line.part === "ASK" ? "Sort" : "Change"} ${line.payee ?? "no name given"} on ${longDate(line.line_date)}`}
                          onClick={() => onOpen({ group: line.group, part: line.part })}
                        >
                          {line.part === "ASK" ? "Sort" : "Change"}
                        </Button>
                      ),
                  },
                ]}
              />
            )}
          </>
        )}
      </Handoff>
      {page.pager}
    </>
  );
}

function LineState({ line, isOpen }: { line: PrintedLine; isOpen: boolean }) {
  if (isOpen) return <span className="chip chip-wait">Needs sorting</span>;
  if (line.part === "LEFT_OUT") return "Left out";
  if (line.part === "IMPORTED")
    return (
      <>
        Counted already
        <span className="sub bank-text">From {line.same_as}</span>
      </>
    );
  if (line.part === "KNOWN")
    return (
      <>
        Duplicate, not added
        <span className="sub">Same as {line.same_as}</span>
      </>
    );
  return (
    <>
      <CountsAs group={{ ...line, is_mixed: false }} />
      {line.same_as && <span className="sub">Duplicate of {line.same_as}, added anyway</span>}
    </>
  );
}

/** One part of the statement by payee. */
function Groups({ statement, about: { value: part, about, empty }, onOpen }: ListProps & { about: (typeof PARTS)[number] }) {
  const inReview = statement.status === "REVIEW";
  const page = usePages(["statement-groups", statement.id, part], (filter) => statementsApi.groups(statement.id, { part, ...filter }));
  const add = useSave(
    (group: StatementGroup) => statementsApi.choose(statement.id, { part, key: group.key, is_in: group.is_in, is_left_out: false }),
    undefined,
    "It will be added",
  );
  return (
    <>
      <ErrorNote error={page.error ?? add.error} />
      <Handoff data={page.data} outline={of(groupsOutline, statement.id, part)} error={page.error}>
        {({ items, total }) => (
          <>
            <p className="hint">{total ? about : empty}</p>
            {total > 0 && (
              <Table
                size="medium"
                rows={items}
                rowKey={idOf}
                columns={[
                  {
                    label: "Payee",
                    bare: true,
                    cell: (group) => (
                      <>
                        {group.payee ?? "No name given"}
                        <span className="sub bank-text">{part === "KNOWN" ? `Same as ${group.same_as}` : part === "IMPORTED" ? `From ${group.same_as}` : group.sample}</span>
                        {group.note && <span className="sub">Note: {group.note}</span>}
                      </>
                    ),
                  },
                  {
                    label: "When",
                    brief: "under",
                    cell: (group) => (group.count > 1 ? `${group.count} times since ${longDate(group.since)}` : longDate(group.since)),
                  },
                  {
                    label: "Amount",
                    brief: "value",
                    kind: "number",
                    tone: (group) => toneOf(group.is_in),
                    cell: (group) => amountOf(group.total, group.is_in),
                  },
                  (part === "SORTED" || part === "LEFT_OUT") && { label: "Counts as", cell: (group) => <CountsAs group={group} /> },
                  inReview && part !== "IMPORTED" && {
                    label: "Actions",
                    brief: "under",
                    kind: "actions",
                    cell: (group) => {
                      const name = group.payee ?? "no name given";
                      return part === "KNOWN" || part === "LEFT_OUT" ? (
                        <Button aria-label={`Add ${name} anyway`} disabled={add.isPending} onClick={() => add.mutate(group)}>
                          Add anyway
                        </Button>
                      ) : (
                        <Button aria-label={`${part === "ASK" ? "Sort" : "Change"} ${name}`} onClick={() => onOpen({ group, part })}>
                          {part === "ASK" ? "Sort" : "Change"}
                        </Button>
                      );
                    },
                  },
                ]}
              />
            )}
            {page.pager}
          </>
        )}
      </Handoff>
    </>
  );
}

type Counted = Pick<StatementGroup, "category_id" | "is_mixed" | "kind" | "other_account_id" | "category_name" | "subcategory_name">;

function CountsAs({ group }: { group: Counted }) {
  const accounts = useAccounts();
  if (group.is_mixed) return <span className="chip">Several</span>;
  if (group.kind === "TRANSFER") {
    const other = accounts.data?.find((item) => item.id === group.other_account_id);
    return (
      <>
        {other ? <AccountName id={other.id} name={other.name} /> : "Transfer"}
        <span className="sub">Between your accounts</span>
      </>
    );
  }
  return (
    <>
      <CategoryMark id={group.category_id} />
      {group.subcategory_name ?? group.category_name ?? "Without a category"}
      {group.subcategory_name && <span className="sub">{group.category_name}</span>}
    </>
  );
}

function SaveForm({ statement, toAdd, onClose }: { statement: StatementImport; toAdd: number; onClose: () => void }) {
  const [startHere, setStartHere] = useState(statement.can_start_here);
  const save = useSave<void, StatementImport>(
    () => statementsApi.save(statement.id, statement.can_start_here && startHere),
    onClose,
    toAdd ? `Added to ${statement.account_name}` : "Statement finished",
  );
  const isSorting = useIsSorting(statement.id);
  const { KNOWN: known, IMPORTED: imported, ASK: open } = statement.counts;
  const name = statement.account_name;
  return (
    <Dialog title={toAdd ? `Add to ${name}` : "Finish this statement"} onClose={onClose}>
      <Form
        submit={toAdd ? `Add ${counted(toAdd, "transaction")}` : "Finish"}
        onSubmit={() => save.mutate()}
        busy={save.isPending}
        blocked={isSorting && "Your last answers are still being saved"}
        error={save.error}
      >
        <ul className="plain-list">
          {open > 0 && (
            <li>
              {counted(open, "line")} {open === 1 ? "is" : "are"} still open. {open === 1 ? "It is" : "They are"} added without a category,
              and you can choose one later. A transfer without its other account is left out.
            </li>
          )}
          {known > 0 && (
            <li>
              {counted(known, "duplicate")} {known === 1 ? "isn't" : "aren't"} added, because Kosh has {known === 1 ? "it" : "them"} already.
            </li>
          )}
          {imported > 0 && (
            <li>
              {counted(imported, "transaction")} {imported === 1 ? "isn't" : "aren't"} added again, because another statement has{" "}
              {imported === 1 ? "it" : "them"} already.
            </li>
          )}
          <li>You can undo all of this later from this page.</li>
        </ul>
        {statement.can_start_here && (
          <label className="check">
            <input type="checkbox" checked={startHere} onChange={(event) => setStartHere(event.target.checked)} />
            <span>
              Let {name} start on {longDate(statement.since)}
              <span className="sub">
                It starts on {longDate(statement.account_starts!)} now, so its graph has no earlier days. Today's balance stays the same.
                Months that are still missing show up as one correction.
              </span>
            </span>
          </label>
        )}
      </Form>
    </Dialog>
  );
}

function Throwing({ statement }: { statement: StatementImport }) {
  const go = useNavigate();
  const inReview = statement.status === "REVIEW";
  const remove = useSave(statementsApi.remove, undefined, inReview ? "Statement removed" : "Import undone");
  return (
    <>
      {!inReview && (
        <p>
          See these transactions on the page of <Link to={`/accounts/${statement.account_id}`}>{statement.account_name}</Link>.
        </p>
      )}
      <Fold card title={inReview ? "Remove this statement" : "Undo this import"}>
        <ErrorNote error={remove.error} />
        <Ending
          text={
            inReview
              ? "Nothing of it was added yet. You can import the file again at any time."
              : "Deletes the transactions this statement added. What you typed or spoke yourself stays, and so does what another saved statement has too."
          }
        >
          <HoldButton
            className="button button-danger"
            disabled={remove.isPending}
            onConfirm={() => remove.mutate(statement.id, { onSuccess: () => go("/statements") })}
          >
            {inReview ? "Hold to remove" : "Hold to undo"}
          </HoldButton>
        </Ending>
      </Fold>
    </>
  );
}
