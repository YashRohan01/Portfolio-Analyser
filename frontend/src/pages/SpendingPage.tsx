import type { Id } from "../api/client";
import { ArrowLeftRight, ChartColumn, ChartPie, Landmark } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { useSearchParams } from "react-router-dom";
import type { Account } from "../api/accounts";
import { entriesApi, type Spending, type SpendingPart } from "../api/entries";
import { accountChoices } from "../components/AccountField";
import { ChooseMany } from "../components/Choose";
import { AddMoney } from "../components/AddMoney";
import { BarChart } from "../components/BarChart";
import { Page } from "../components/Layout";
import { MoneyTable } from "../components/MoneyTable";
import { usePages } from "../components/Pager";
import { usePeriod } from "../components/PeriodPicker";
import { Segments } from "../components/Segments";
import { Handoff, useKnown } from "../components/Skeleton";
import { SpendingBars } from "../components/SpendingBars";
import { ErrorNote, Field, Fold, Title } from "../components/ui";
import { accountColors, useAccounts } from "../lib/accounts";
import { longDate, rupees } from "../lib/format";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { accountsOutline, entriesOutline, of, spendingOutline } from "../lib/outlines";

const KINDS = [
  { value: "", label: "All" },
  { value: "EXPENSE", label: "Expenses" },
  { value: "INCOME", label: "Income" },
  { value: "TRANSFER", label: "Transfers" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/** What the list below is narrowed down to by a click on a bar. */
type Chosen = { name: string; category_id?: Id; uncategorised?: boolean; account?: Id; q?: string };

/** Most people have none. */
const UNSORTED = of({ ...entriesOutline, first: { total: 0 } }, "unsorted");

export function SpendingPage() {
  const { since, until, isValid, picker } = usePeriod();
  const accounts = useKnown(useAccounts().data, accountsOutline);
  const [params] = useSearchParams();
  const [picked, setPicked] = useKept<Id[]>("accounts", params.getAll("account"));
  const [chosen, setChosen] = useKept<Chosen | null>("chosen", null);
  const list = useRef<HTMLDivElement>(null);
  const spending = useQuery({
    queryKey: ["spending", since, until, picked],
    queryFn: () => entriesApi.spending({ since, until, account_id: picked }),
    enabled: isValid,
    placeholderData: keepPreviousData,
  });
  const unsorted = useQuery({
    queryKey: ["entries", "unsorted"],
    queryFn: () => entriesApi.list({ uncategorised: true, limit: 1 }),
  });
  const show = (next: Chosen) => {
    setChosen(next);
    list.current?.scrollIntoView?.();
  };
  const [everything, setEverything] = useKept("everything", false);
  return (
    <Page title="Spending" lead="Where your money goes, across bank accounts, cards and cash." actions={<AddMoney />}>
      {!chosen?.uncategorised && (
        <Handoff data={unsorted.data} outline={UNSORTED} error={unsorted.error}>
          {({ total: missing }) =>
            missing > 0 && (
              <p className="notice">
                {missing === 1 ? "1 transaction has" : `${missing} transactions have`} no category.{" "}
                <button
                  type="button"
                  className="text-button"
                  onClick={() => {
                    setEverything(true);
                    show({ name: "Without a category", uncategorised: true });
                  }}
                >
                  Sort them
                </button>
              </p>
            )
          }
        </Handoff>
      )}
      <div className="stack">
        {picker}
        {accounts.length > 1 && (
          <div className="toolbar">
            <Field label="Accounts">
              {(field) => (
                <ChooseMany
                  {...field}
                  all="All accounts"
                  values={picked}
                  choices={accountChoices(accounts)}
                  onChange={(values) => setPicked(values)}
                />
              )}
            </Field>
          </div>
        )}
      </div>
      <ErrorNote error={spending.error} />
      <Handoff data={spending.data} outline={of(spendingOutline, "page", picked)} error={spending.error} what="your spending">
        {(spending) => <Report spending={spending} accounts={accounts} onShow={show} />}
      </Handoff>
      <div ref={list} className="anchor">
        <Transactions
          period={everything && chosen?.uncategorised ? {} : { since, until }}
          chosen={chosen}
          accounts={picked}
          onClear={() => {
            setChosen(null);
            setEverything(false);
          }}
        />
      </div>
    </Page>
  );
}

type ReportProps = { spending: Spending; accounts: Account[]; onShow: (chosen: Chosen) => void };

function Report({ spending, accounts, onShow }: ReportProps) {
  const total = Number(spending.total);
  const previous = Number(spending.previous);
  const days = Math.round((Date.parse(spending.until) - Date.parse(spending.since)) / 86_400_000) + 1;
  return (
    <>
      <dl className="stats">
        <div>
          <dt>Total spent</dt>
          <dd>{rupees(total)}</dd>
          <dd>{comparison(total, previous) || "Nothing to compare with yet"}</dd>
        </div>
        <div>
          <dt>A day, on average</dt>
          <dd>{rupees(total / days)}</dd>
          <dd>Over {counted(days, "day")}</dd>
        </div>
        <div>
          <dt>
            <span className="is-data">
              {longDate(spending.previous_since)} to {longDate(spending.previous_until)}
            </span>
          </dt>
          <dd>{rupees(previous)}</dd>
          <dd>The period before</dd>
        </div>
      </dl>
      {!total && <p className="hint">No expenses in this period. Choose a longer one above to see where your money goes.</p>}
      {(total > 0 || previous > 0) && (
        <div className="halves">
          <section className="card">
            <Title icon={ChartPie}>Spending by category</Title>
            <SpendingBars pictures parts={spending.by_category} onShow={(part) => onShow(inCategory(part))} />
          </section>
          <section className="card">
            <Title icon={Landmark}>Spending by account</Title>
            <SpendingBars
              parts={spending.by_account}
              colors={accountColors(spending.by_account, accounts)}
              onShow={(part, ...inside) => {
                const account = inside.at(-1);
                onShow(
                  account
                    ? { ...inCategory(part), name: `${part.name}, ${account.name}`, account: account.ref! }
                    : { name: part.name, account: part.ref! },
                );
              }}
            />
          </section>
        </div>
      )}
      {total > 0 && (
        <section className="card">
          <Title icon={ChartColumn}>Spending over time</Title>
          <BarChart label="Spending over time" name="Spent" rows={spending.points} step={spending.step} />
        </section>
      )}
      {(total > 0 || previous > 0) && (
        <Fold card title="Spending by payee" summary={mostOf(spending.by_payee)} remember="spending-payee">
          <SpendingBars
            parts={spending.by_payee}
            onShow={(part) => onShow({ name: part.name, q: part.name })}
            fixed={(part, index) => part.name === "No payee" || (index === 10 && / others$/.test(part.name))}
          />
        </Fold>
      )}
    </>
  );
}

const inCategory = (part: SpendingPart): Chosen =>
  part.ref === null ? { name: part.name, uncategorised: true } : { name: part.name, category_id: part.ref };

function comparison(now: number, before: number): string {
  if (!before) return "";
  const change = now - before;
  if (!change) return "The same as before";
  return `${rupees(Math.abs(change))} ${change > 0 ? "more" : "less"} than before`;
}

/** The largest part, so the rest only has to be opened by those who want it. */
function mostOf(parts: SpendingPart[]): string | undefined {
  const [first] = parts;
  return first && Number(first.amount) > 0 ? `Most: ${first.name}, ${rupees(first.amount)}` : undefined;
}

type TransactionsProps = {
  period: { since?: string; until?: string };
  accounts: Id[];
  chosen: Chosen | null;
  onClear: () => void;
};

function Transactions({ period, accounts, chosen, onClear }: TransactionsProps) {
  const [kind, setKind] = useKept<Kind>("kind", "");
  const [text, setText] = useKept("text", "");
  const q = useDebounced(text.trim());
  const { name, account, ...narrowed } = chosen ?? { name: "" };
  const typed = chosen ? { kind: chosen.uncategorised ? "" : "EXPENSE" } : { q, kind };
  const filter = { ...typed, ...narrowed, account_id: account === undefined ? accounts : [account], ...period };
  const page = usePages(["entries", filter], (paging) => entriesApi.list({ ...filter, ...paging }));
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={ArrowLeftRight}>{chosen ? name : "Transactions"}</Title>
        {chosen ? (
          <button type="button" className="text-button" onClick={onClear}>
            Show all transactions
          </button>
        ) : (
          <div className="toolbar">
            <Segments label="Show" options={KINDS} value={kind} onChange={setKind} />
            <Field label="Payee, note or category">
              {(field) => (
                <input
                  {...field}
                  type="search"
                  placeholder="e.g. groceries"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              )}
            </Field>
          </div>
        )}
      </div>
      <ErrorNote error={page.error} />
      <Handoff data={page.data} outline={of(entriesOutline, "spending", accounts, kind)} error={page.error}>
        {({ items, total }) =>
          total === 0 ? (
            <p className="hint">
              {chosen
                ? "Nothing here in this period. Choose a longer one above."
                : q
                  ? `Nothing matches “${q}” in this period. Try fewer letters or a longer period.`
                  : "Nothing in this period yet. Add what you spend with the buttons at the top, or choose a longer period."}
            </p>
          ) : (
            <>
              <MoneyTable items={items} />
              {page.pager}
            </>
          )
        }
      </Handoff>
    </section>
  );
}
