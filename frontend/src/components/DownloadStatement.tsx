import { Download } from "lucide-react";
import { useState } from "react";
import type { Account } from "../api/accounts";
import { statementsApi } from "../api/statements";
import { today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { Form } from "./Form";
import { Button, Dialog, Field } from "./ui";

function keepFile(content: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(content);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

/** Everything Kosha has for an account, as a file for a spreadsheet. */
export function DownloadStatement({ account }: { account: Account }) {
  const [open, setOpen] = useState(false);
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const save = useSave<void, Blob>(
    () => statementsApi.download(account.id, { since, until }),
    (content) => {
      keepFile(content, `${account.name} ${until || today()}.csv`);
      setOpen(false);
    },
    "Statement downloaded",
  );
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <Download size={16} aria-hidden />
        Download
      </Button>
      {open && (
        <Dialog title={`Download ${account.name}`} onClose={() => setOpen(false)} narrow>
          <Form submit="Download CSV" onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
            <div className="field-row">
              <Field label="From, optional">
                {(field) => (
                  <input {...field} type="date" max={until || today()} value={since} onChange={(event) => setSince(event.target.value)} />
                )}
              </Field>
              <Field label="To, optional">
                {(field) => (
                  <input
                    {...field}
                    type="date"
                    min={since || undefined}
                    max={today()}
                    value={until}
                    onChange={(event) => setUntil(event.target.value)}
                  />
                )}
              </Field>
            </div>
            <p className="hint">Leave both empty for everything since {account.name} started. Excel and Google Sheets open this file.</p>
          </Form>
        </Dialog>
      )}
    </>
  );
}
