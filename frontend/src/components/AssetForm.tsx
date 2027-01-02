import { useMutation, useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { type Asset, type AssetField, type AssetKind, assetsApi, type Estimate, type Values } from "../api/assets";
import { type FormStart, typed } from "../api/formStart";
import { useAccounts } from "../lib/accounts";
import { dayAfter, today } from "../lib/format";
import { useSave } from "../lib/useSave";
import { useAccountChoice } from "./AccountField";
import { AssetTypePicker } from "./AssetTypePicker";
import { Form, type Step } from "./Form";
import { ConfirmFigures, hasReceipt, RECEIPT, ReceiptFields } from "./ReceiptFields";
import { CheckPayment, isNewTerms, type Shown } from "./PaymentTerms";
import { Choose } from "./Choose";
import { Segments } from "./Segments";
import { SellAsset } from "./SellAsset";
import { TRADES } from "./TransactionForm";
import { Button, Dialog, ErrorNote, Field, Fold, Loading } from "./ui";
import { NumberInput } from "./NumberInput";

export const useAssetTypes = () => useQuery({ queryKey: ["asset-types"], queryFn: assetsApi.types, staleTime: Infinity });

/** The official rate on a day, or null if the type has none that old. */
export function officialRate(kind: AssetKind, day: string): string | null {
  const found = kind.rates.filter((item) => item.since <= day).at(-1);
  return found ? String(Number(found.rate)) : null;
}

const isMain = (field: AssetField) => field.required || field.opening || field.kind === "choice" || field.name === "maturity_date";

/** Shorter forms stay on one page. */
const FEW = 6;
/** How the money grows, which is asked after what was put in. */
const isTerm = (field: AssetField) => field.kind === "choice" || field.kind === "percent";

type Props = { /** Said in the chat. */ start?: FormStart; existing?: Asset; /** Chosen already, by its key. */ type?: string; onClose: () => void; top?: ReactNode };

export function AssetForm({ existing, start, type, onClose, top }: Props) {
  const types = useAssetTypes();
  const [key, setKey] = useState(existing?.type ?? type ?? start?.asset_type ?? "");
  const [trade, setTrade] = useState<"BUY" | "SELL">("BUY");
  const kind = types.data?.find((item) => item.key === key);
  const questions = (
    <>
      <ErrorNote error={types.error} />
      {types.isPending && <Loading what="the list" />}
      {types.data && !kind && <AssetTypePicker types={types.data.filter((item) => !item.retired)} onPick={setKey} />}
      {kind && <Questions key={key} kind={kind} existing={existing} start={start} onClose={onClose} onBack={() => setKey("")} />}
    </>
  );
  return (
    <Dialog title={existing ? `Edit ${existing.name}` : "Add transaction"} onClose={onClose} steady>
      <div className="stack">
        {top}
        {!existing && <Segments label="Type" options={TRADES} value={trade} onChange={setTrade} />}
        {trade === "SELL" ? <SellAsset onClose={onClose} /> : questions}
      </div>
    </Dialog>
  );
}

/** These take the same amount every month by themselves. */
const REPEATING = ["BANK_RD", "PO_RD"];

/** What was said, under the names of the questions. */
const answersOf = (start: FormStart | undefined): Values =>
  Object.fromEntries(
    Object.entries({ name: start?.name, amount: typed(start?.amount), start_date: start?.date, maturity_date: start?.end_date }).flatMap(
      ([name, value]) => (value ? [[name, value]] : []),
    ),
  );

type QuestionsProps = { kind: AssetKind; existing?: Asset; start?: FormStart; onClose: () => void; onBack: () => void };

function Questions({ kind, existing, start, onClose, onBack }: QuestionsProps) {
  const fields = kind.fields.filter((field) => !existing || !field.opening);
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(
      fields.map((field) => [field.name, answersOf(start)[field.name] ?? (existing ? (existing.values[field.name] ?? null) : field.default)]),
    ),
  );
  const [ownRate, setOwnRate] = useState(!!existing);
  const fromSalary = kind.labels.length > 0;
  const account = useAccountChoice({
    saved: existing ? (start?.account_id ?? existing.account_id) : undefined,
    start: start?.account_id ?? (fromSalary ? null : undefined),
    without: fromSalary ? "Taken from my salary before I get it" : undefined,
  });
  const [doubt, setDoubt] = useState<Estimate | null>(null);
  const save = useSave<Values, unknown>(
    (answers) => (existing ? assetsApi.change(existing.id, answers, account.id) : assetsApi.add(kind.key, answers, account.id)),
    onClose,
    existing ? "Changes saved" : `${kind.name} added`,
  );

  /** Figures of the user's own that are far off are shown once more before they are used. */
  const check = useMutation({
    mutationFn: () => assetsApi.estimate(kind.key, values),
    onSuccess: (estimate) => (estimate.current_differs || estimate.maturity_differs ? setDoubt(estimate) : save.mutate(values)),
  });
  const withReceipt = hasReceipt(kind);
  const hasOwn = withReceipt && (values.payout ?? "0") === "0" && !!(values.current_amount || values.maturity_amount);
  const busy = check.isPending || save.isPending;

  function answer(name: string, value: string) {
    if (name === "rate") setOwnRate(true);
    const next = { ...values, [name]: value || null };
    if (name === "start_date" && !ownRate && value && "rate" in values) next.rate = officialRate(kind, value) ?? next.rate;
    setValues(next);
  }

  const accounts = useAccounts().data;
  const [checking, setChecking] = useState(false);
  const before: Shown = {
    amount: existing?.values.amount ?? null,
    quantity: null,
    frequency: "Every month",
    end_date: existing?.values.maturity_date ?? null,
    account_name: accounts?.find((item) => item.id === existing?.account_id)?.name ?? null,
    status: "ACTIVE",
  };
  const after: Shown = { ...before, amount: values.amount ?? null, end_date: values.maturity_date ?? null, account_name: account.name };
  const isNewPayment = !!existing && REPEATING.includes(kind.key) && isNewTerms(before, after);
  const send = () => (hasOwn ? check.mutate() : save.mutate(values));

  const inputs = (list: AssetField[]) => (
    <div className="field-row">
      {list.map((field) => (
        <Question
          key={field.name}
          field={field}
          value={values[field.name] ?? ""}
          after={field.name === "maturity_date" ? values.start_date : null}
          onChange={(value) => answer(field.name, value)}
        />
      ))}
    </div>
  );
  const asked = fields.filter((field) => !RECEIPT.includes(field.name));
  const main = asked.filter(isMain);
  const more = asked.filter((field) => !isMain(field));
  const type = (
    <div className="field">
      <span className="field-label">Type</span>
      <div className="picked">
        <span>
          {kind.name} <span className="sub">{kind.about}</span>
        </span>
        {!existing && (
          <Button kind="quiet" onClick={onBack}>
            Change
          </Button>
        )}
      </div>
    </div>
  );
  const receipt = withReceipt && <ReceiptFields kind={kind} values={values} onChange={(change) => setValues({ ...values, ...change })} />;
  const paidFrom = account.field(fromSalary ? "Your share is paid from" : "Paid from", {
    hint: "Interest and sales go into it too",
    date: values.start_date ?? undefined,
  });
  const isLong = withReceipt || main.length > FEW;
  const steps: Step[] = [
    {
      title: withReceipt ? "Where, how much and until when" : "The main things",
      content: (
        <>
          {type}
          {inputs(main.filter((field) => !isTerm(field)))}
          {paidFrom}
        </>
      ),
    },
    {
      title: withReceipt ? "Interest and amounts" : "Terms",
      content: (
        <>
          {inputs(main.filter(isTerm))}
          {receipt}
        </>
      ),
    },
    { title: "More details, all optional", content: inputs(more) },
  ].filter((_, index) => [true, main.some(isTerm) || withReceipt, more.length > 0][index]);

  return (
    <>
      <Form
        submit={existing ? "Save changes" : "Save asset"}
        onSubmit={() => (isNewPayment ? setChecking(true) : send())}
        onBack={existing ? undefined : onBack}
        busy={busy}
        error={checking ? null : (check.error ?? save.error)}
        steps={isLong ? steps : undefined}
        saved={!!existing}
      >
        {type}
        {inputs(main)}
        {paidFrom}
        {more.length > 0 && (
          <Fold title="More details" summary="Optional">
            {inputs(more)}
          </Fold>
        )}
      </Form>
      {checking && !doubt && (
        <CheckPayment
          name={existing!.name}
          before={before}
          after={after}
          busy={busy}
          error={check.error ?? save.error}
          onConfirm={send}
          onClose={() => setChecking(false)}
        />
      )}
      {doubt && (
        <ConfirmFigures
          estimate={doubt}
          values={values}
          busy={busy}
          onMine={() => {
            setDoubt(null);
            save.mutate(values);
          }}
          onCalculated={() => {
            const answers = { ...values };
            if (doubt.current_differs) answers.current_amount = answers.current_on = null;
            if (doubt.maturity_differs) answers.maturity_amount = null;
            setValues(answers);
            setDoubt(null);
            save.mutate(answers);
          }}
          onClose={() => setDoubt(null)}
        />
      )}
    </>
  );
}

const STEPS: Partial<Record<AssetField["kind"], string>> = { money: "0.01", price: "0.000001", quantity: "0.000001", percent: "0.0001" };

type QuestionProps = {
  field: AssetField;
  value: string;
  /** The day before the first one allowed. */ after?: string | null;
  onChange: (value: string) => void;
};

function Question({ field, value, after, onChange }: QuestionProps) {
  const step = STEPS[field.kind];
  const optional = !field.required && field.kind !== "choice" && isMain(field);
  return (
    <Field label={optional ? `${field.label}, optional` : field.label} hint={field.hint}>
      {(props) => {
        const shared = { ...props, value, required: field.required };
        const placeholder = field.example ?? undefined;
        if (field.kind === "choice") {
          return <Choose {...shared} choices={field.options} onChange={onChange} />;
        }
        if (field.kind === "date" || field.kind === "past_date") {
          return (
            <input
              {...shared}
              type="date"
              min={after ? dayAfter(after) : undefined}
              max={field.kind === "past_date" ? today() : undefined}
              onChange={(event) => onChange(event.target.value)}
            />
          );
        }
        if (step) {
          return (
            <NumberInput
              {...shared}
              money={field.kind === "money" || field.kind === "price"}
              placeholder={placeholder}
              min={field.required && field.kind !== "percent" ? step : "0"}
              max={field.kind === "percent" ? "100" : undefined}
              step={step}
              onChange={(event) => onChange(event.target.value)}
            />
          );
        }
        return (
          <input {...shared} type="text" placeholder={placeholder} maxLength={500} onChange={(event) => onChange(event.target.value)} />
        );
      }}
    </Field>
  );
}
