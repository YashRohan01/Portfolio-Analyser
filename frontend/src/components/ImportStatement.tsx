import { FileUp } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { accountsApi } from "../api/accounts";
import { type Id, ApiError } from "../api/client";
import { LOCKED, type StatementImport, type StatementLook, statementsApi } from "../api/statements";
import { useAccounts } from "../lib/accounts";
import { counted } from "../lib/parts";
import { periodOf } from "../lib/period";
import { NEW, newAccounts, reasonFor, suggested } from "../lib/statementFiles";
import { useSave } from "../lib/useSave";
import { accountChoices } from "./AccountField";
import { type Choice, Choose } from "./Choose";
import { Form } from "./Form";
import { WithLogo } from "./Logo";
import { PasswordInput } from "./PasswordInput";
import { Button, Dialog, ErrorNote, Field, Loading } from "./ui";

/** The button, and the form behind it. */
export function ImportStatement({ accountId, primary }: { accountId?: Id; primary?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button kind={primary ? "primary" : "plain"} onClick={() => setOpen(true)}>
        <FileUp size={16} aria-hidden />
        Import statements
      </Button>
      {open && <ImportForm accountId={accountId} onClose={() => setOpen(false)} />}
    </>
  );
}

const TYPES = ".pdf,.csv,.txt,.xls,.xlsx";

/** One of the files, from the moment it is given until it is read into its account. */
type Given = {
  id: number;
  file: File;
  password: string;
  state: "LOOKING" | "LOCKED" | "FAILED" | "FOUND";
  look?: StatementLook;
  /** An account, or a new one from `newAccounts`. */
  account: string | null;
  error?: unknown;
  /** What the server says about the password. */
  refusal?: string;
};

const isLocked = (error: unknown): error is ApiError => error instanceof ApiError && error.status === LOCKED;
const isSame = (one: File, other: File) =>
  one.name === other.name && one.size === other.size && one.lastModified === other.lastModified;

/** The files with the account each one seems to be for. They are looked at one after the other. */
function useFiles(accountId?: Id) {
  const [files, setFiles] = useState<Given[]>([]);
  const nextId = useRef(0);
  const queue = useRef(Promise.resolve());
  const change = (id: number, values: Partial<Given>) =>
    setFiles((all) => all.map((item) => (item.id === id ? { ...item, ...values } : item)));

  const look = (item: Given) => {
    change(item.id, { state: "LOOKING", error: undefined, refusal: undefined });
    queue.current = queue.current.then(async () => {
      try {
        const found = await statementsApi.look(item);
        change(item.id, { state: "FOUND", look: found, account: suggested(found, accountId) });
      } catch (error) {
        if (isLocked(error)) change(item.id, { state: "LOCKED", refusal: item.password ? error.message : undefined });
        else change(item.id, { state: "FAILED", error });
      }
    });
  };
  const add = (given: File[]) => {
    const fresh = given
      .filter((file) => !files.some((item) => isSame(item.file, file)))
      .map((file): Given => ({ id: nextId.current++, file, password: "", state: "LOOKING", account: null }));
    setFiles([...files, ...fresh]);
    fresh.forEach(look);
  };
  const remove = (id: number) => setFiles((all) => all.filter((item) => item.id !== id));
  return { files, add, look, change, remove };
}

function ImportForm({ accountId, onClose }: { accountId?: Id; onClose: () => void }) {
  const go = useNavigate();
  const accounts = useAccounts();
  const usable = (accounts.data ?? []).filter((item) => !item.closed_on && item.type !== "CASH");
  const { files, add, look, change, remove } = useFiles(accountId);
  const made = useRef(new Map<string, Id>()); // new accounts, so that a second try doesn't add them again
  const missing = newAccounts(files.flatMap((item) => item.look ?? []));
  const choices: Choice[] = [
    ...accountChoices(usable),
    ...missing.map((item) => ({ value: item.key, label: item.name, sub: "New, added for you" })),
  ];

  const accountOf = async (chosen: string): Promise<Id> => {
    const wanted = missing.find((item) => item.key === chosen);
    if (!wanted) return chosen;
    const known = made.current.get(chosen);
    if (known) return known;
    const { name, bank, last4, is_card } = wanted;
    const { id } = await accountsApi.add({ type: is_card ? "CREDIT_CARD" : "SAVINGS", name, bank, last4 });
    made.current.set(chosen, id);
    return id;
  };
  /** The oldest first. One that can't be read stays in the list with its problem. */
  const readAll = async () => {
    const done: StatementImport[] = [];
    const order = [...files].sort((one, other) => one.look!.since.localeCompare(other.look!.since));
    // All accounts before any statement, because a payment from one to another is only recognised when both are there
    const owners = new Map<string, Id>();
    for (const chosen of new Set(order.map((item) => item.account!))) owners.set(chosen, await accountOf(chosen));
    for (const item of order) {
      try {
        const account_id = owners.get(item.account!)!;
        done.push(await statementsApi.read({ account_id, file: item.file, password: item.password }));
        remove(item.id);
      } catch (error) {
        change(item.id, { error });
      }
    }
    return { done, failed: order.length - done.length };
  };
  const read = useSave<void, Awaited<ReturnType<typeof readAll>>>(readAll, ({ done, failed }) => {
    if (failed) return;
    onClose();
    if (done.length === 1) go(`/statements/${done[0].id}`, { state: { isNew: true } });
    else go("/statements");
  });

  const count = files.length;
  const isLooking = files.some((item) => item.state === "LOOKING");
  const blocked =
    (isLooking && "Kosh is still looking at your files") ||
    (files.some((item) => item.state === "LOCKED") && "A file needs its password. Open it, or take it off the list") ||
    (files.some((item) => item.state === "FAILED") && "A file can't be read. Take it off the list");
  const targets = new Set(files.map((item) => item.account)).size;

  return (
    <Dialog title="Import statements" onClose={onClose} steady>
      <ErrorNote error={accounts.error} />
      {accounts.isPending && <Loading what="your accounts" />}
      {accounts.data && (
        <Form
          submit={count > 1 ? `Confirm ${count} statements` : "Confirm"}
          busyText="Reading"
          busy={read.isPending}
          error={read.error}
          blocked={blocked}
          onSubmit={() => read.mutate()}
        >
          <p>
            Add as many statements as you like, of one bank or several. Kosh finds the account each one is for, and you confirm it.
          </p>
          <Field label={count ? "Add more statements" : "Statements"} hint="PDF, Excel or CSV from your bank, for any period">
            {(field) => (
              <input
                {...field}
                type="file"
                className={count ? "add-more" : undefined}
                multiple
                accept={TYPES}
                required={!count}
                disabled={read.isPending}
                onChange={(event) => {
                  add([...(event.target.files ?? [])]);
                  event.target.value = ""; // so the same file can be given again after it was taken off
                }}
              />
            )}
          </Field>
          {count > 0 && (
            <ul className="statement-files" aria-label="Your statements">
              {files.map((item) => (
                <FileRow
                  key={item.id}
                  item={item}
                  choices={choices}
                  busy={read.isPending}
                  onChoose={(account) => change(item.id, { account, error: undefined })}
                  onOpen={(password) => look({ ...item, password })}
                  onPassword={(password) => change(item.id, { password, refusal: undefined })}
                  onRemove={() => remove(item.id)}
                />
              ))}
            </ul>
          )}
          {count > 1 && !blocked && (
            <p role="status">
              {count} statements for {counted(targets, "account")}. Check each match, then confirm them all.
            </p>
          )}
          <p className="hint">Kosh reads the files on its own server, without AI. It keeps the transactions, never the files or their passwords.</p>
        </Form>
      )}
    </Dialog>
  );
}

type RowProps = {
  item: Given;
  choices: Choice[];
  busy: boolean;
  onChoose: (account: string) => void;
  onOpen: (password: string) => void;
  onPassword: (password: string) => void;
  onRemove: () => void;
};

/** One file, what it is, and the account it belongs to. */
function FileRow({ item, choices, busy, onChoose, onOpen, onPassword, onRemove }: RowProps) {
  const { file, look, state, error } = item;
  return (
    <li>
      <div className="section-head">
        <div className="statement-file">
          {look ? (
            <WithLogo name={look.bank ?? file.name}>
              <b>{[look.bank ?? "Bank not named", look.is_card && "credit card"].filter(Boolean).join(" ")}</b>
            </WithLogo>
          ) : (
            <b>{state === "LOOKING" ? "Looking at this file…" : state === "LOCKED" ? "Protected by a password" : "Can't be read"}</b>
          )}
          <span className="sub">{file.name}</span>
          {look && (
            <span className="sub">
              {periodOf(look)}, {counted(look.lines, "transaction")}
            </span>
          )}
        </div>
        <Button kind="quiet" disabled={busy} aria-label={`Take ${file.name} off the list`} onClick={onRemove}>
          Take off
        </Button>
      </div>
      <ErrorNote error={error} />
      {state === "LOCKED" && <Unlock item={item} onOpen={onOpen} onPassword={onPassword} />}
      {look && (
        <Field label="Belongs to" hint={reasonFor(look, item.account)}>
          {(field) => (
            <Choose
              {...field}
              aria-label={`Account for ${file.name}`}
              required
              value={item.account ?? ""}
              choices={choices.filter((choice) => !choice.value.startsWith(NEW) || isFor(choice.value, look, item.account))}
              onChange={onChoose}
            />
          )}
        </Field>
      )}
    </li>
  );
}

/** A new account is only offered for a statement of the same kind. */
const isFor = (key: string, look: StatementLook, chosen: string | null) =>
  key === chosen || key.includes(look.is_card ? "|CARD|" : "|BANK|");

function Unlock({ item, onOpen, onPassword }: { item: Given } & Pick<RowProps, "onOpen" | "onPassword">) {
  const [hasNone, setHasNone] = useState(false);
  if (hasNone) {
    return (
      <div className="notice" role="status">
        <p>
          This statement can't be opened without its password, and Kosh never tries to guess it. Look in your bank's email or app, or
          download the statement again from its website.
        </p>
        <div className="actions">
          <Button onClick={() => setHasNone(false)}>I have it now</Button>
        </div>
      </div>
    );
  }
  return (
    <>
      <Field
        label="Password of the statement"
        check={item.refusal}
        hint="Your bank protects this file. The email it came with usually says what the password is"
      >
        {(field) => (
          <PasswordInput
            {...field}
            autoComplete="off"
            placeholder="As your bank gave it"
            required
            maxLength={200}
            value={item.password}
            onChange={(event) => onPassword(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault(); // opens this file, instead of confirming them all
              if (item.password) onOpen(item.password);
            }}
          />
        )}
      </Field>
      <div className="actions">
        <Button
          disabled={!item.password}
          title={item.password ? undefined : "Enter the password first"}
          onClick={() => onOpen(item.password)}
        >
          Open statement
        </Button>
        <Button kind="quiet" onClick={() => setHasNone(true)}>
          I don't have the password
        </Button>
      </div>
    </>
  );
}
