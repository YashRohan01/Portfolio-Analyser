import { FileUp } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { type Id, ApiError } from "../api/client";
import { LOCKED, type StatementImport, statementsApi } from "../api/statements";
import { useAccounts } from "../lib/accounts";
import { useSave } from "../lib/useSave";
import { accountChoices } from "./AccountField";
import { Choose } from "./Choose";
import { Form } from "./Form";
import { PasswordInput } from "./PasswordInput";
import { Button, Dialog, ErrorNote, Field, Loading } from "./ui";

/** The button, and the form behind it. */
export function ImportStatement({ accountId, primary }: { accountId?: Id; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button kind={primary ? "primary" : "plain"} onClick={() => setOpen(true)}>
        <FileUp size={16} aria-hidden />
        Import statement
      </Button>
      {open && <ImportForm accountId={accountId} onClose={() => setOpen(false)} />}
    </>
  );
}

const TYPES = ".pdf,.csv,.txt,.xls,.xlsx";

function ImportForm({ accountId, onClose }: { accountId?: Id; onClose: () => void }) {
  const go = useNavigate();
  const accounts = useAccounts();
  const usable = (accounts.data ?? []).filter((item) => !item.closed_on);
  const [picked, setPicked] = useState<Id | null>(accountId ?? null);
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [isLocked, setLocked] = useState(false);
  const [hasNone, setHasNone] = useState(false);
  const chosen = picked ?? (usable.length === 1 ? usable[0].id : null);

  const read = useSave<void, StatementImport>(
    () => statementsApi.read({ account_id: chosen!, file: file!, password }),
    (statement) => {
      onClose();
      go(`/statements/${statement.id}`, { state: { isNew: true } });
    },
  );
  const send = () =>
    read.mutate(undefined, {
      onError: (error) => {
        if (error instanceof ApiError && error.status === LOCKED) setLocked(true);
      },
    });
  const wasRefused = read.error instanceof ApiError && read.error.status === LOCKED;
  const refusal = wasRefused && password ? (read.error as ApiError).message : undefined;

  return (
    <Dialog title="Import statement" onClose={onClose} steady>
      <ErrorNote error={accounts.error} />
      {accounts.isPending && <Loading what="your accounts" />}
      {accounts.data && !usable.length && <p>Add the bank account or card first. Then you can import its statements.</p>}
      {usable.length > 0 && (
        <Form
          submit={isLocked ? "Open statement" : "Read statement"}
          busyText="Reading it"
          busy={read.isPending}
          error={wasRefused ? null : read.error}
          blocked={hasNone && "It needs its password"}
          onSubmit={send}
        >
          <Field label="Account" hint="The bank account or card this statement is for">
            {(field) => (
              <Choose
                {...field}
                required
                value={chosen === null ? "" : String(chosen)}
                choices={accountChoices(usable)}
                onChange={(value) => setPicked(value)}
              />
            )}
          </Field>
          <Field label="Statement" hint="PDF, Excel or CSV from your bank, for any period">
            {(field) => (
              <input
                {...field}
                type="file"
                accept={TYPES}
                required
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  // Another file can have another password, or none
                  setPassword("");
                  setLocked(false);
                  setHasNone(false);
                  read.reset();
                }}
              />
            )}
          </Field>
          {isLocked && !hasNone && (
            <>
              <Field
                label="Password of the statement"
                check={refusal}
                hint="Your bank protects this file. The email it came with usually says what the password is"
              >
                {(field) => (
                  <PasswordInput
                    {...field}
                    autoFocus
                    autoComplete="off"
                    placeholder="As your bank gave it"
                    required
                    maxLength={200}
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      if (read.error) read.reset();
                    }}
                  />
                )}
              </Field>
              <div className="actions">
                <Button kind="quiet" onClick={() => setHasNone(true)}>
                  I don't have the password
                </Button>
              </div>
            </>
          )}
          {hasNone && (
            <div className="notice" role="status">
              <p>
                This statement can't be opened without its password, and Kosh never tries to guess it. Look in your bank's email or app, or
                download the statement again from its website.
              </p>
              <div className="actions">
                <Button onClick={() => setHasNone(false)}>I have it now</Button>
              </div>
            </div>
          )}
          <p className="hint">Kosh reads the file on its own server, without AI. It keeps the transactions, never the file or its password.</p>
        </Form>
      )}
    </Dialog>
  );
}
