import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { entriesApi, type Spending, type SpendingPart } from "../api/entries";
import { AddMoney } from "../components/AddMoney";
import { BarChart } from "../components/BarChart";
import { Page } from "../components/Layout";
import { MoneyTable } from "../components/MoneyTable";
import { usePages } from "../components/Pager";
import { usePeriod } from "../components/PeriodPicker";
import { Segments } from "../components/Segments";
import { CardSkeleton, Handoff } from "../components/Skeleton";
import { SpendingBars } from "../components/SpendingBars";
import { ErrorNote, Field, Fold } from "../components/ui";
import { longDate, rupees } from "../lib/format";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";

const KINDS = [
  { value: "", label: "All" },
  { value: "EXPENSE", label: "Expenses" },
  { value: "INCOME", label: "Income" },
  { value: "TRANSFER", label: "Transfers" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/** What the list below is narrowed down to by a click on a bar. */
type Chosen = { name: string; category_id?: number; uncategorised?: boolean; account_id?: number; q?: string };

export function SpendingPage() {
  const { since, until, isValid, picker } = usePeriod();
  const [chosen, setChosen] = useKept<Chosen | null>("chosen", null);
  const list = useRef<HTMLDivElement>(null);
  const spending = useQuery({
    queryKey: ["spending", since, until],
    queryFn: () => entriesApi.spending({ since, until }),
    enabled: isValid,
    placeholderData: keepPreviousData,
  });
  const unsorted = useQuery({
    queryKey: ["entries", "unsorted"],
    queryFn: () => entriesApi.list({ uncategorised: true, limit: 1 }),
  });
  const missing = unsorted.data?.total ?? 0;
  const show = (next: Chosen) => {
    setChosen(next);
    list.current?.scrollIntoView?.();
  };
  const [everything, setEverything] = useKept("everything", false);
  return (
    <Page title="Spending" actions={<AddMoney />}>
      {missing > 0 && !chosen?.uncategorised && (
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
      )}
      {picker}
      <ErrorNote error={spending.error} />
      {!spending.error && (
        <Handoff
          ready={!!spending.data}
          what="your spending"
          skeleton={
            <>
              <CardSkeleton chart />
              <CardSkeleton />
            </>
          }
        >
          {() => <Report spending={spending.data!} onShow={show} />}
        </Handoff>
      )}
      <div ref={list} className="anchor">
        <Transactions
          period={everything && chosen?.uncategorised ? {} : { since, until }}
          chosen={chosen}
          onClear={() => {
            setChosen(null);
            setEverything(false);
          }}
        />
      </div>
    </Page>
  );
}

function Report({ spending, onShow }: { spending: Spending; onShow: (chosen: Chosen) => void }) {
  const total = Number(spending.total);
  const previous = Number(spending.previous);
  const days = Math.round((Date.parse(spending.until) - Date.parse(spending.since)) / 86_400_000) + 1;
  return (
    <>
      <section className="card">
        <dl className="totals">
          <div className="lead">
            <dt>Spent</dt>
            <dd>{rupees(total)}</dd>
          </div>
          <div>
            <dt>
              {longDate(spending.previous_since)} to {longDate(spending.previous_until)}
            </dt>
            <dd>
              {rupees(previous)} <small>{comparison(total, previous)}</small>
            </dd>
          </div>
          <div>
            <dt>A day, on average</dt>
            <dd>{rupees(total / days)}</dd>
          </div>
        </dl>
        {total > 0 && <BarChart label="Spending over time" name="Spent" rows={spending.points} step={spending.step} />}
        {!total && <p className="hint">No expenses in this period. Choose a longer one above to see where your money goes.</p>}
      </section>
      {(total > 0 || previous > 0) && (
        <div className="halves">
          <section className="card">
            <h2>By category</h2>
            <SpendingBars
              parts={spending.by_category}
              onShow={(part) =>
                onShow(part.ref === null ? { name: part.name, uncategorised: true } : { name: part.name, category_id: part.ref })
              }
            />
          </section>
          <div className="stack">
            <Fold card title="By payee" summary={mostOf(spending.by_payee)} remember="spending-payee">
              <SpendingBars
                parts={spending.by_payee}
                onShow={(part) => onShow({ name: part.name, q: part.name })}
                fixed={(part, index) => part.name === "No payee" || (index === 10 && / others$/.test(part.name))}
              />
            </Fold>
            <Fold card title="By account" summary={mostOf(spending.by_account)} remember="spending-account">
              <SpendingBars parts={spending.by_account} onShow={(part) => onShow({ name: part.name, account_id: part.ref! })} />
            </Fold>
          </div>
        </div>
      )}
    </>
  );
}

function comparison(now: number, before: number): string {
  if (!before) return "";
  const change = now - before;
  if (!change) return "the same";
  return `${rupees(Math.abs(change))} ${change > 0 ? "more now" : "less now"}`;
}

/** The largest part, so the rest only has to be opened by those who want it. */
function mostOf(parts: SpendingPart[]): string | undefined {
  const [first] = parts;
  return first && Number(first.amount) > 0 ? `Most: ${first.name}, ${rupees(first.amount)}` : undefined;
}

type TransactionsProps = { period: { since?: string; until?: string }; chosen: Chosen | null; onClear: () => void };

function Transactions({ period, chosen, onClear }: TransactionsProps) {
  const [kind, setKind] = useKept<Kind>("kind", "");
  const [text, setText] = useKept("text", "");
  const q = useDebounced(text.trim());
  const { name, ...narrowed } = chosen ?? { name: "" };
  const typed = chosen ? { kind: chosen.uncategorised ? "" : "EXPENSE" } : { q, kind };
  const filter = { ...typed, ...narrowed, ...period };
  const page = usePages(["entries", filter], (paging) => entriesApi.list({ ...filter, ...paging }));
  return (
    <section className="card">
      <div className="section-head">
        <h2>{chosen ? name : "Transactions"}</h2>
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
      {page.data && !page.data.total && (
        <p className="hint">
          {chosen
            ? "Nothing here in this period. Choose a longer one above."
            : q
              ? `Nothing matches “${q}” in this period. Try fewer letters or a longer period.`
              : "Nothing in this period yet. Add what you spend with the buttons at the top, or choose a longer period."}
        </p>
      )}
      {!!page.data?.total && (
        <>
          <MoneyTable items={page.data.items} />
          {page.pager}
        </>
      )}
    </section>
  );
}
