import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { categoriesApi } from "../api/categories";
import type { EntryKind } from "../api/entries";
import { type Part, type StatementGroup, type StatementImport, statementsApi } from "../api/statements";
import { useAccounts } from "../lib/accounts";
import { longDate, rupeesExact } from "../lib/format";
import { counted } from "../lib/parts";
import { useSelection } from "../lib/useSelection";
import { type Answer, reloadStatement, type Unsaved } from "../lib/useSorting";
import { accountChoices } from "./AccountField";
import { CategoryChoices, fullName } from "./CategoryChoices";
import { useCategories } from "./CategoryFields";
import { CategoryPicker } from "./CategoryPicker";
import { Choose } from "./Choose";
import { Form } from "./Form";
import { NoteField } from "./NoteField";
import { Pager } from "./Pager";
import { Segments } from "./Segments";
import { Button, Dialog, ErrorNote, Field, Fold, Loading } from "./ui";

type Props = {
  statement: StatementImport;
  group: StatementGroup;
  part: Part;
  /** Goes on to the next question, or closes when this was the last. */
  onDone: () => void;
  onClose: () => void;
  hasNext: boolean;
  /** Takes the answer for the whole group and saves it in the background. Without it, the dialog waits. */
  onAnswer?: (answer: Answer) => void;
  /** An earlier answer that couldn't be saved. It is filled in again. */
  unsaved?: Unsaved;
};

/** One payee of a statement: what was it for? */
export function StatementQuestion({ statement, group, part, onDone, onClose, hasNext, onAnswer, unsaved }: Props) {
  const out = group.is_in ? "INCOME" : "EXPENSE";
  const [kind, setKind] = useState<EntryKind>(unsaved?.answer.kind ?? group.kind);
  const [categoryId, setCategoryId] = useState(unsaved?.answer.category_id ?? group.category_id);
  const [otherId, setOtherId] = useState(unsaved?.answer.other_account_id ?? group.other_account_id);
  const [note, setNote] = useState<string | null>(unsaved?.answer.note ?? null); // empty until the user types, so other notes stay
  const [remember, setRemember] = useState<boolean | null>(unsaved?.answer.remember ?? null);
  const categories = useCategories();
  const accounts = useAccounts();
  const fitting = useQuery({
    queryKey: ["suggestion", out, group.payee],
    queryFn: () => categoriesApi.suggest(group.payee ?? "", out),
    enabled: !!group.payee,
  });
  // Another cab may well be for something else, so that answer is for this statement unless the user says more
  const always = remember ?? (fitting.data?.options ?? []).length < 2;
  const lines = useLines(statement, group, part);
  const isTransfer = kind === "TRANSFER";
  const name = group.payee ?? "this payee";
  const some = lines.selected.length > 0;

  const queries = useQueryClient();
  const saving = useMutation({
    mutationFn: (answer: Answer) =>
      statementsApi.choose(statement.id, {
        part,
        key: group.key,
        is_in: group.is_in,
        line_ids: some ? lines.selected : undefined,
        ...answer,
      }),
    onSuccess: () => reloadStatement(queries),
  });
  const choose = { ...saving, error: saving.error ?? unsaved?.error };
  const send = (answer: Answer) => {
    if (onAnswer && !some) return onAnswer(answer);
    choose.mutate(answer, {
      onSuccess: () => {
        // What is left of the group stays open, so the rest can be sorted too
        if (some && lines.selected.length < group.count) {
          lines.clear();
          setNote(null);
        } else onDone();
      },
    });
  };
  const others = (accounts.data ?? []).filter((item) => item.id !== statement.account_id && !item.closed_on);

  return (
    <Dialog title={group.payee ?? "No name given"} onClose={onClose} question>
      <Form
        submit={some ? `Save ${counted(lines.selected.length, "payment")}` : hasNext ? "Save and next" : "Save"}
        busy={choose.isPending}
        error={choose.error ?? categories.error}
        aside={
          <>
            <Button onClick={() => send({ is_left_out: true })} disabled={choose.isPending}>
              Leave out
            </Button>
            {hasNext && (
              <Button kind="quiet" onClick={onDone}>
                Skip
              </Button>
            )}
          </>
        }
        onSubmit={() =>
          send({
            kind,
            category_id: isTransfer ? null : categoryId,
            other_account_id: isTransfer ? otherId : null,
            note: note ?? undefined,
            remember: !isTransfer && !some && always && !!group.key,
          })
        }
      >
        <div className="question-about">
          <p className="question-sum">
            <b className={group.is_in ? "up" : "down"}>{rupeesExact(group.total)}</b> {group.is_in ? "came in" : "went out"}
            {group.count > 1 && ` over ${group.count} payments`}
            {group.since === group.until
              ? ` on ${longDate(group.since)}`
              : `, ${longDate(group.since)} to ${longDate(group.until)}`}
          </p>
          <BankText text={group.sample} />
        </div>
        <div className="field">
          <span className="field-label">Type</span>
          <Segments
            label="Type"
            options={[
              { value: out, label: group.is_in ? "Income" : "Expense" },
              { value: "TRANSFER", label: "Between my accounts" },
            ]}
            value={kind}
            onChange={setKind}
          />
        </div>
        {isTransfer ? (
          others.length ? (
            <Field
              label={group.is_in ? "It came from" : "It went to"}
              hint="Such as a card bill or cash from an ATM. It isn't counted as spending"
            >
              {(field) => (
                <Choose
                  {...field}
                  required
                  value={otherId ?? ""}
                  choices={accountChoices(others)}
                  onChange={(value) => setOtherId(value)}
                />
              )}
            </Field>
          ) : (
            <p className="hint">Add the other account first, on the Accounts page. Cash and cards are accounts too.</p>
          )
        ) : (
          <>
            {categories.isPending ? (
              <Loading what="your categories" />
            ) : (
              <CategoryPicker
                categories={categories.data ?? []}
                kind={out}
                value={categoryId}
                onChange={setCategoryId}
                hint={group.is_mixed ? "These payments are in different categories now" : undefined}
                required
              />
            )}
            <CategoryChoices
              options={fitting.data?.reason === "ASK" ? fitting.data.options : []}
              value={categoryId}
              onPick={setCategoryId}
            />
            {!!group.key && !some && (
              <label className="check check-top">
                <input type="checkbox" checked={always} onChange={(event) => setRemember(event.target.checked)} />
                <span>
                  Always use this for {name}
                  <span className="sub">In all statements, and for earlier payments that you didn't sort yourself</span>
                </span>
              </label>
            )}
          </>
        )}
        <NoteField
          value={note ?? group.note ?? ""}
          onChange={setNote}
          hint={group.notes_differ ? "These payments have different notes now. What you write here replaces them" : undefined}
        />
        {group.count > 1 && (
          <Fold
            title="Sort single payments"
            summary={some ? `${lines.selected.length} chosen` : `All ${group.count} get this answer`}
          >
            {lines.list}
          </Fold>
        )}
      </Form>
    </Dialog>
  );
}

const LONG_TEXT = 110; // letters, about three lines on a phone

/** What the bank printed. A long one is cut, so that the questions below it stay in view. */
function BankText({ text }: { text: string }) {
  const [whole, setWhole] = useState(false);
  const isLong = text.length > LONG_TEXT;
  return (
    <div>
      <p className={isLong && !whole ? "hint bank-text bank-text-cut" : "hint bank-text"}>Your bank wrote “{text}”</p>
      {isLong && (
        <button type="button" className="text-button hint" aria-expanded={whole} onClick={() => setWhole(!whole)}>
          {whole ? "Show less" : "Show all of it"}
        </button>
      )}
    </div>
  );
}

const PAGE_OF_LINES = 10;

/** The payments of a group with a checkbox each. */
function useLines(statement: StatementImport, group: StatementGroup, part: Part) {
  const [offset, setOffset] = useState(0);
  const filter = { part, key: group.key, is_in: group.is_in, limit: PAGE_OF_LINES, offset };
  const lines = useQuery({
    queryKey: ["statement-lines", statement.id, filter],
    queryFn: () => statementsApi.lines(statement.id, filter),
    enabled: group.count > 1,
  });
  const { selected, has, toggle, clear } = useSelection((lines.data?.items ?? []).map((item) => item.id));
  const list = (
    <div data-aside>
      <ErrorNote error={lines.error} />
      {lines.isPending && <Loading what="the payments" />}
      <ul className="pick-lines">
        {lines.data?.items.map((line) => (
          <li key={line.id}>
            <label className="choice">
              <input type="checkbox" checked={has(line.id)} onClick={(event) => toggle(line.id, event)} readOnly />
              <span>
                <b className={group.is_in ? "up" : "down"}>{rupeesExact(Math.abs(Number(line.amount)))}</b> on{" "}
                {longDate(line.line_date)}
                <span className="sub">{fullName(line.category_name, line.subcategory_name) ?? line.description}</span>
                {line.note && <span className="sub">{line.note}</span>}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <Pager offset={offset} size={PAGE_OF_LINES} total={lines.data?.total ?? 0} onChange={setOffset} />
    </div>
  );
  return { selected, clear, list };
}
