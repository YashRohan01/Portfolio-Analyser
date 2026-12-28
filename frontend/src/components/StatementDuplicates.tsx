import { useState } from "react";
import { type Duplicate, type DuplicateAnswers, type Keep, type StatementImport, statementsApi } from "../api/statements";
import { longDate, rupeesExact } from "../lib/format";
import { counted } from "../lib/parts";
import { useSave } from "../lib/useSave";
import { Form } from "./Form";
import { usePages } from "./Pager";
import { Button, Dialog, ErrorNote, Loading } from "./ui";

const idOf = (item: Duplicate) => `${item.line_date} ${item.amount}`;

type Way = { keep: Keep; label: string; about: string };

/** How many of the same transactions can stay: one, both or all. */
function waysFor({ recorded, lines }: Duplicate): Way[] {
  const [mine, bank] = [recorded.length, lines.length];
  const all = mine + bank;
  return [
    { keep: "RECORDED", label: mine === 1 ? "Keep one" : `Keep ${mine}`, about: "What is in Kosh stays, and nothing is added" },
    ...(bank > mine ? [{ keep: "STATEMENT" as const, label: `Keep ${bank}`, about: "As many as your statement has" }] : []),
    { keep: "ALL", label: all === 2 ? "Keep both" : `Keep all ${all}`, about: "They are different transactions" },
  ];
}

/** Transactions with the date and amount of one that is in Kosh already. The user says how many of them are real. */
export function StatementDuplicates({ statement, onClose }: { statement: StatementImport; onClose: () => void }) {
  const [everything, setEverything] = useState<Keep | null>(null);
  const [choices, setChoices] = useState<Record<string, DuplicateAnswers["choices"][number]>>({});
  const page = usePages(["statement-duplicates", statement.id], (filter) => statementsApi.duplicates(statement.id, filter));
  const save = useSave(
    () => statementsApi.chooseDuplicates(statement.id, { everything, choices: Object.values(choices) }),
    onClose,
    "Your choice is saved",
  );
  const total = page.data?.total ?? 0;
  const forAll = (keep: Keep) => {
    setEverything(keep);
    setChoices({});
  };
  const keepOf = (item: Duplicate) => {
    const keep = choices[idOf(item)]?.keep ?? everything ?? item.keep;
    return keep === "STATEMENT" && item.lines.length <= item.recorded.length ? "RECORDED" : keep;
  };
  return (
    <Dialog title="Possible duplicates" onClose={onClose}>
      <Form
        submit="Save choice"
        busy={save.isPending}
        error={save.error}
        blocked={!page.data && "The duplicates are still loading"}
        onSubmit={() => save.mutate(undefined)}
      >
        <p>
          {total === 1 ? "A transaction" : "Transactions"} in this statement {total === 1 ? "has" : "have"} the same date and amount as what
          is in Kosh already. Choose how many to keep.
        </p>
        <ErrorNote error={page.error} />
        {page.isPending && <Loading what="the duplicates" />}
        {total > 1 && (
          <div className="actions">
            <Button onClick={() => forAll("STATEMENT")}>
              Keep one of each
            </Button>
            <Button onClick={() => forAll("ALL")}>
              Keep all
            </Button>
          </div>
        )}
        {page.data?.items.map((item) => (
          <fieldset key={idOf(item)} className="duplicate">
            <legend>
              {longDate(item.line_date)},{" "}
              <span className={Number(item.amount) > 0 ? "up" : "down"}>{rupeesExact(Math.abs(Number(item.amount)))}</span>
            </legend>
            <dl>
              <dt>In Kosh</dt>
              <dd>{item.recorded.join(", ")}</dd>
              <dt>In the statement</dt>
              <dd>
                {item.lines.map((line) => (
                  <span key={line.id} className="duplicate-line">
                    {line.payee ?? "No name given"}
                    <span className="sub bank-text">{line.description}</span>
                  </span>
                ))}
              </dd>
            </dl>
            {waysFor(item).map((way) => (
              <label key={way.keep} className="choice">
                <input
                  type="radio"
                  name={idOf(item)}
                  checked={keepOf(item) === way.keep}
                  onChange={() =>
                    setChoices({ ...choices, [idOf(item)]: { line_date: item.line_date, amount: item.amount, keep: way.keep } })
                  }
                />
                <span>
                  {way.label}
                  <span className="sub">{way.about}</span>
                </span>
              </label>
            ))}
          </fieldset>
        ))}
        {page.pager}
      </Form>
    </Dialog>
  );
}

/** Said above the statement for as long as it is in review. */
export function DuplicateWarning({ statement, onOpen }: { statement: StatementImport; onOpen: () => void }) {
  const { duplicates } = statement;
  const leftOut = statement.counts.KNOWN;
  if (statement.status !== "REVIEW" || !duplicates) return null;
  const parts = [leftOut && `${leftOut} won't be added`, duplicates - leftOut && `${duplicates - leftOut} will be added anyway`];
  return (
    <div className="notice" role="status">
      <p>
        {counted(duplicates, "possible duplicate")}: the same date and amount {duplicates === 1 ? "is" : "are"} in Kosh already.{" "}
        {parts.filter(Boolean).join(", ")}.
      </p>
      <div className="actions">
        <Button onClick={onOpen}>Check duplicates</Button>
      </div>
    </div>
  );
}
