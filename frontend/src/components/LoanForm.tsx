import { useState } from "react";
import { type FormStart, typed } from "../api/formStart";
import { type Loan, loansApi } from "../api/loans";
import { today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { Form, type Step } from "./Form";
import { CheckPayment, isNewTerms, type Shown } from "./PaymentTerms";
import { Dialog, Field } from "./ui";
import { NumberInput } from "./NumberInput";

const plain = (value: string | number | null | undefined) => (value ? String(Number(value)) : "");

type Owed = { owed: string; on: string };

function OwedFields({ value, onChange }: { value: Owed; onChange: (value: Owed) => void }) {
  return (
    <div className="field-row">
      <Field label="Amount owed (₹)" hint="As your lender shows it">
        {(field) => (
          <NumberInput
            {...field}
            money
            placeholder="e.g. 1850000"
            min="0"
            step="0.01"
            required
            value={value.owed}
            onChange={(event) => onChange({ ...value, owed: event.target.value })}
          />
        )}
      </Field>
      <Field label="On">
        {(field) => (
          <input
            {...field}
            type="date"
            required
            max={today()}
            value={value.on}
            onChange={(event) => onChange({ ...value, on: event.target.value })}
          />
        )}
      </Field>
    </div>
  );
}

const monthly = (day: string) => (day ? `Every month, on day ${day}` : "Every month");

type Props = { existing?: Loan; /** Said in the chat. */ start?: FormStart; onClose: () => void };

export function LoanForm({ existing, start, onClose }: Props) {
  const [name, setName] = useState(start?.name ?? existing?.name ?? "");
  const [lender, setLender] = useState(existing?.lender ?? "");
  const [emi, setEmi] = useState(plain((existing && start?.amount) || existing?.emi));
  const [day, setDay] = useState(plain(existing?.emi_day));
  const [owed, setOwed] = useState<Owed>({ owed: typed(start?.amount) ?? "", on: today() });
  const account = useAccountChoice({ saved: existing ? (start?.account_id ?? existing.account_id) : undefined, start: start?.account_id, without: "No account" });
  const save = useSave<void, void>(
    () => {
      const details = {
        name,
        lender: lender || null,
        emi: emi || null,
        emi_day: Number(day) || null,
        account_id: account.id,
      };
      return existing ? loansApi.change(existing.id, details) : loansApi.add({ ...details, ...owed });
    },
    onClose,
    existing ? "Loan changed" : "Loan added",
  );
  const [checking, setChecking] = useState(false);
  const before: Shown = {
    amount: existing?.emi ?? null,
    quantity: null,
    frequency: monthly(plain(existing?.emi_day)),
    end_date: null,
    account_name: existing?.account_name ?? null,
    status: "ACTIVE",
  };
  const after: Shown = { ...before, amount: emi || null, frequency: monthly(day), account_name: account.name };
  const isNewEmi = !!existing && !!(existing.emi || emi) && isNewTerms(before, after);
  const steps: Step[] = [
    {
      title: "The loan",
      content: (
        <>
          <div className="field-row">
            <Field label="Name" hint="Such as Home loan">
              {(field) => (
                <input
                  {...field}
                  type="text"
                  placeholder="e.g. Home loan"
                  maxLength={60}
                  required
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              )}
            </Field>
            <Field label="Lender, optional">
              {(field) => (
                <input
                  {...field}
                  type="text"
                  placeholder="e.g. SBI"
                  maxLength={60}
                  value={lender}
                  onChange={(event) => setLender(event.target.value)}
                />
              )}
            </Field>
          </div>
          {!existing && <OwedFields value={owed} onChange={setOwed} />}
        </>
      ),
    },
    {
      title: "Monthly payment (EMI), optional",
      content: (
        <>
          <div className="field-row">
            <Field label={day ? "EMI (₹)" : "EMI (₹), optional"}>
              {(field) => (
                <NumberInput
                  {...field}
                  money
                  placeholder="e.g. 18500"
                  min="0.01"
                  step="0.01"
                  required={!!day}
                  value={emi}
                  onChange={(event) => setEmi(event.target.value)}
                />
              )}
            </Field>
            <Field label="EMI day, optional" hint="Day of the month">
              {(field) => (
                <NumberInput
                  {...field}
                  placeholder="e.g. 5"
                  min={1}
                  max={31}
                  value={day}
                  onChange={(event) => setDay(event.target.value)}
                />
              )}
            </Field>
          </div>
          {account.field("EMI is paid from", {
            hint: "You are told when it has too little. To have the EMI taken out by itself, add a recurring payment for this loan",
          })}
        </>
      ),
    },
  ];
  return (
    <Dialog title={existing ? `Edit ${existing.name}` : "Add loan"} onClose={onClose} steady>
      <Form
        submit={existing ? "Save changes" : "Save loan"}
        onSubmit={() => (isNewEmi ? setChecking(true) : save.mutate())}
        busy={save.isPending}
        error={checking ? null : save.error}
        steps={steps}
        saved={!!existing}
      />
      {checking && (
        <CheckPayment
          name={name}
          issuer={lender || null}
          before={before}
          after={after}
          busy={save.isPending}
          error={save.error}
          onConfirm={() => save.mutate()}
          onClose={() => setChecking(false)}
        />
      )}
    </Dialog>
  );
}

/** What is still owed changes with every EMI. Earlier amounts are kept for the graph. */
export function OwedForm({ loan, onClose }: { loan: Loan; onClose: () => void }) {
  const [owed, setOwed] = useState<Owed>({ owed: "", on: today() });
  const save = useSave<void, void>(() => loansApi.setOwed(loan.id, owed), onClose, "Amount owed updated");
  return (
    <Dialog title={`Update ${loan.name}`} onClose={onClose}>
      <Form submit="Save amount" onSubmit={() => save.mutate()} busy={save.isPending} error={save.error}>
        <OwedFields value={owed} onChange={setOwed} />
      </Form>
    </Dialog>
  );
}
