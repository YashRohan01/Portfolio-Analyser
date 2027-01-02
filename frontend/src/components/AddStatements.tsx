import { useState } from "react";
import { type StatementImport, statementsApi } from "../api/statements";
import { counted } from "../lib/parts";
import { useSave } from "../lib/useSave";
import { Form } from "./Form";
import { Button, Dialog } from "./ui";

const sum = (items: StatementImport[], of: (item: StatementImport) => number) => items.reduce((total, item) => total + of(item), 0);

/** Adds the transactions of every statement that is still in review. */
export function AddStatements({ statements }: { statements: StatementImport[] }) {
  const [open, setOpen] = useState(false);
  if (statements.length < 2 && !open) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>Add all {statements.length}</Button>
      {open && <AddForm statements={statements} onClose={() => setOpen(false)} />}
    </>
  );
}

function AddForm({ statements, onClose }: { statements: StatementImport[]; onClose: () => void }) {
  // The oldest first. What is added by one can change what the next one still has, so each is read again before.
  const add = useSave<void, void>(
    async () => {
      for (const { id } of [...statements].sort((one, other) => one.since.localeCompare(other.since))) {
        const now = await statementsApi.get(id);
        if (now.status === "REVIEW") await statementsApi.save(id, now.can_start_here);
      }
    },
    onClose,
    "Your statements are added",
  );
  const open = sum(statements, (item) => item.counts.ASK);
  const known = sum(statements, (item) => item.counts.KNOWN);
  const starting = [...new Set(statements.filter((item) => item.can_start_here).map((item) => item.account_name))];
  return (
    <Dialog title={`Add ${counted(statements.length, "statement")}`} onClose={onClose}>
      <Form
        submit={`Add all ${statements.length}`}
        busy={add.isPending}
        busyText="Adding them"
        error={add.error}
        onSubmit={() => add.mutate()}
      >
        <ul className="plain-list">
          {open > 0 && (
            <li>
              {counted(open, "line")} {open === 1 ? "is" : "are"} added without a category, and you can choose one later. A transfer without
              its other account is left out.
            </li>
          )}
          {known > 0 && (
            <li>
              {counted(known, "possible duplicate")} {known === 1 ? "isn't" : "aren't"} added. Open a statement first to decide yourself.
            </li>
          )}
          <li>What two statements both have is counted only once.</li>
          {starting.length > 0 && (
            <li>{starting.join(" and ")} will start with the oldest statement. Today's balance stays the same.</li>
          )}
          <li>You can undo each statement later from its page.</li>
        </ul>
      </Form>
    </Dialog>
  );
}
