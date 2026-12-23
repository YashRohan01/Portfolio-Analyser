import { useQuery } from "@tanstack/react-query";
import { CircleCheck, ListChecks } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { type Part, type StatementGroup, type StatementImport, statementsApi } from "../api/statements";
import { AccountName } from "../components/AccountCards";
import { Form } from "../components/Form";
import { HoldButton } from "../components/HoldButton";
import { Page } from "../components/Layout";
import { usePages } from "../components/Pager";
import { Segments } from "../components/Segments";
import { CardSkeleton, PageSkeleton } from "../components/Skeleton";
import { StatementQuestion } from "../components/StatementQuestion";
import { Table } from "../components/Table";
import { Button, Dialog, Ending, ErrorNote, Fold, Title } from "../components/ui";
import { useAccounts } from "../lib/accounts";
import { longDate, rupees, rupeesExact } from "../lib/format";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { useSave } from "../lib/useSave";
import { periodOf } from "./StatementsPage";

const PARENT = { to: "/statements", label: "Statements" };

export function StatementPage() {
  const id = Number(useParams().id);
  const found = useQuery({ queryKey: ["statement-import", id], queryFn: () => statementsApi.get(id) });
  const [saving, setSaving] = useState(false);
  const statement = found.data;
  if (!statement) {
    return (
      <Page title="Statement" parent={PARENT}>
        {found.error ? <ErrorNote error={found.error} /> : <PageSkeleton />}
      </Page>
    );
  }
  const toAdd = statement.counts.ASK + statement.counts.SORTED;
  const inReview = statement.status === "REVIEW";
  return (
    <Page
      key={id}
      title={periodOf(statement)}
      lead={
        <>
          <AccountName id={statement.account_id} name={statement.account_name} />, {statement.file_name}
        </>
      }
      parent={PARENT}
      actions={
        inReview ? (
          <Button kind="primary" onClick={() => setSaving(true)}>
            {toAdd ? `Add ${counted(toAdd, "transaction")}` : "Finish"}
          </Button>
        ) : undefined
      }
    >
      <Checks statement={statement} />
      <dl className="stats">
        <div>
          <dt>Money out</dt>
          <dd>{rupees(statement.money_out)}</dd>
        </div>
        <div>
          <dt>Money in</dt>
          <dd>{rupees(statement.money_in)}</dd>
        </div>
        <div>
          <dt>{inReview ? "Still to sort" : "Added"}</dt>
          <dd>{inReview ? counted(statement.asks, "payee") : counted(toAdd, "transaction")}</dd>
          <dd>Out of {counted(statement.lines, "line")} in the statement</dd>
        </div>
      </dl>
      <Groups statement={statement} />
      <Throwing statement={statement} />
      {saving && <SaveForm statement={statement} toAdd={toAdd} onClose={() => setSaving(false)} />}
    </Page>
  );
}

/** Whether the file was read completely, and whether it is the right one. */
function Checks({ statement }: { statement: StatementImport }) {
  const { account_name: name, breaks, unread, status } = statement;
  const differs = statement.kosha_balance !== null && Number(statement.kosha_balance) !== Number(statement.closing_balance);
  const problems = [
    status === "REVIEW" &&
      statement.names_account === false &&
      `The last 4 digits of ${name} aren't in this file. Check that it is a statement of this account.`,
    breaks > 0 &&
      `The balance your bank prints doesn't follow in ${counted(breaks, "place")}, so a line may be missing. Compare the totals below with the statement.`,
    unread > 0 && `${counted(unread, "line")} couldn't be read. Add ${unread === 1 ? "it" : "them"} by hand.`,
    differs &&
      `On ${longDate(statement.until)} your bank shows ${rupeesExact(statement.closing_balance)} and Kosha ${rupeesExact(statement.kosha_balance)}. ` +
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

const PARTS: { value: Part; label: string; about: string; empty: string }[] = [
  {
    value: "ASK",
    label: "To sort",
    about: "Kosha doesn't know what these were for. Answer the ones you want, and leave the rest open.",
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
    label: "In Kosha already",
    about: "You added these before, or an investment did. They aren't added a second time.",
    empty: "Nothing in this statement was in Kosha before.",
  },
  { value: "LEFT_OUT", label: "Left out", about: "These don't come into Kosha.", empty: "Nothing is left out." },
];

const OPEN: (typeof PARTS)[number] = {
  value: "ASK",
  label: "Without a category",
  about: "These were added without a category. Choose one on the page of the account or under Spending.",
  empty: "Everything that was added has a category.",
};

const idOf = (group: StatementGroup) => `${group.key} ${group.is_in}`;

function Groups({ statement }: { statement: StatementImport }) {
  const inReview = statement.status === "REVIEW";
  const [part, setPart] = useKept<Part>("part", inReview && statement.counts.ASK ? "ASK" : "SORTED");
  const [open, setOpen] = useState<StatementGroup | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const page = usePages(["statement-groups", statement.id, part], (filter) => statementsApi.groups(statement.id, { part, ...filter }));
  const add = useSave(
    (group: StatementGroup) =>
      statementsApi.choose(statement.id, { part, key: group.key, is_in: group.is_in, is_left_out: false }),
    undefined,
    "It will be added",
  );
  // Once it is saved there is nothing to do here any more
  const parts = inReview ? PARTS : PARTS.map((item) => (item.value === "ASK" ? OPEN : item));
  const { about, empty } = parts.find((item) => item.value === part)!;
  const items = page.data?.items ?? [];

  const after = (group: StatementGroup) => {
    const done = [...skipped, idOf(group)];
    return part === "ASK" ? items.find((item) => !done.includes(idOf(item))) : undefined;
  };
  const start = (group: StatementGroup) => {
    setSkipped([]);
    setOpen(group);
  };

  return (
    <section className="card">
      <div className="section-head">
        <Title icon={ListChecks}>By payee</Title>
        {inReview && part === "ASK" && items.length > 1 && <Button onClick={() => start(items[0])}>Sort one by one</Button>}
      </div>
      <Segments
        tabs
        label="Part of the statement"
        value={part}
        onChange={setPart}
        options={parts.map((item) => ({
          value: item.value,
          label: (
            <>
              {item.label} <span className="count">{statement.counts[item.value]}</span>
            </>
          ),
        }))}
      />
      <ErrorNote error={page.error ?? add.error} />
      {page.isPending && <CardSkeleton rows={5} />}
      {page.data && <p className="hint">{page.data.total ? about : empty}</p>}
      {!!page.data?.total && (
        <>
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
                    <span className="sub bank-text">{part === "KNOWN" ? `Same as ${group.same_as}` : group.sample}</span>
                  </>
                ),
              },
              {
                label: "When",
                cell: (group) => (group.count > 1 ? `${group.count} times since ${longDate(group.since)}` : longDate(group.since)),
              },
              {
                label: "Amount",
                kind: "number",
                tone: (group) => (group.is_in ? "up" : ""),
                cell: (group) => `${group.is_in ? "+" : "−"}${rupeesExact(group.total)}`,
              },
              (part === "SORTED" || part === "LEFT_OUT") && { label: "Counts as", cell: (group) => <CountsAs group={group} /> },
              inReview && {
                label: "Actions",
                kind: "actions",
                cell: (group) => {
                  const name = group.payee ?? "no name given";
                  return part === "KNOWN" || part === "LEFT_OUT" ? (
                    <Button aria-label={`Add ${name} anyway`} disabled={add.isPending} onClick={() => add.mutate(group)}>
                      Add anyway
                    </Button>
                  ) : (
                    <Button aria-label={`${part === "ASK" ? "Sort" : "Change"} ${name}`} onClick={() => start(group)}>
                      {part === "ASK" ? "Sort" : "Change"}
                    </Button>
                  );
                },
              },
            ]}
          />
          {page.pager}
        </>
      )}
      {open && (
        <StatementQuestion
          key={idOf(open)}
          statement={statement}
          group={open}
          part={part}
          hasNext={!!after(open)}
          onClose={() => setOpen(null)}
          onDone={() => {
            setSkipped([...skipped, idOf(open)]);
            setOpen(after(open) ?? null);
          }}
        />
      )}
    </section>
  );
}

function CountsAs({ group }: { group: StatementGroup }) {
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
  const { KNOWN: known, ASK: open } = statement.counts;
  const name = statement.account_name;
  return (
    <Dialog title={toAdd ? `Add to ${name}` : "Finish this statement"} onClose={onClose}>
      <Form
        submit={toAdd ? `Add ${counted(toAdd, "transaction")}` : "Finish"}
        onSubmit={() => save.mutate()}
        busy={save.isPending}
        error={save.error}
      >
        <ul className="plain-list">
          {open > 0 && (
            <li>
              {counted(open, "line")} {open === 1 ? "is" : "are"} still open. {open === 1 ? "It is" : "They are"} added without a category, and
              you can choose one later. A transfer without its other account is left out.
            </li>
          )}
          {known > 0 && (
            <li>
              {counted(known, "line")} {known === 1 ? "is" : "are"} in Kosha already, so {known === 1 ? "it isn't" : "they aren't"} added again.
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
                It starts on {longDate(statement.account_starts)} now, so its graph has no earlier days. Today's balance stays the same. Months
                that are still missing show up as one correction.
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
              : "Deletes the transactions this statement added. What you typed or spoke yourself stays."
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
