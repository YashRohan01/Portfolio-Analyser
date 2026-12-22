import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { entriesApi, type Spending, type SpendingPart } from "../api/entries";
import { AddMoney } from "../components/AddMoney";
import { BarChart } from "../components/BarChart";
import { Page } from "../components/Layout";
import { MoneyTable } from "../components/MoneyTable";
import { Pager } from "../components/Pager";
import { usePeriod } from "../components/PeriodPicker";
import { Segments } from "../components/Segments";
import { CardSkeleton, Handoff } from "../components/Skeleton";
import { ErrorNote } from "../components/ui";
import { longDate, rupees, share } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";

const PAGE = 30;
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
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const spending = useQuery({
    queryKey: ["spending", since, until],
    queryFn: () => entriesApi.spending({ since, until }),
    enabled: isValid,
    placeholderData: keepPreviousData,
  });
  const unsorted = useQuery({ queryKey: ["entries", "unsorted"], queryFn: () => entriesApi.list({ uncategorised: true, limit: 1 }) });
  const missing = unsorted.data?.total ?? 0;
  const show = (next: Chosen) => {
    setChosen(next);
    list.current?.scrollIntoView?.();
  };
  const [everything, setEverything] = useState(false);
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
          key={JSON.stringify([since, until, chosen])}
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
        {!total && <p className="hint">No expenses in this period.</p>}
      </section>
      {(total > 0 || previous > 0) && (
        <div className="halves">
          <Parts
            title="By category"
            parts={spending.by_category}
            onShow={(part) => onShow(part.ref === null ? { name: part.name, uncategorised: true } : { name: part.name, category_id: part.ref })}
          />
          <Parts
            title="By payee"
            parts={spending.by_payee}
            onShow={(part) => onShow({ name: part.name, q: part.name })}
            fixed={(part, index) => part.name === "No payee" || (index === 10 && / others$/.test(part.name))}
          />
          <Parts title="By account" parts={spending.by_account} onShow={(part) => onShow({ name: part.name, account_id: part.ref! })} />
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

type PartsProps = {
  title: string;
  parts: SpendingPart[];
  onShow: (part: SpendingPart) => void;
  /** Parts that can't be looked up in the list. */
  fixed?: (part: SpendingPart, index: number) => boolean;
};

function Parts({ title, parts, onShow, fixed }: PartsProps) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <ul className="bars">
        {parts.map((part, index) => (
          <li key={`${part.ref}-${part.name}`}>
            <span className="bar-name">
              {fixed?.(part, index) || !Number(part.amount) ? (
                part.name
              ) : (
                <button type="button" className="text-button plain" onClick={() => onShow(part)}>
                  {part.name}
                </button>
              )}
              <span className="sub">{Number(part.previous) ? `${rupees(part.previous)} before` : "nothing before"}</span>
            </span>
            <span className="num bar-value">{rupees(part.amount)}</span>
            <span className="num">{share(part.share)}</span>
            <span className="bar-track">
              {part.share > 0 && <i style={{ width: `${part.share * 100}%` }} />}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type TransactionsProps = { period: { since?: string; until?: string }; chosen: Chosen | null; onClear: () => void };

function Transactions({ period, chosen, onClear }: TransactionsProps) {
  const [kind, setKind] = useState<Kind>("");
  const [text, setText] = useState("");
  const [offset, setOffset] = useState(0);
  const q = useDebounced(text.trim());
  const { name, ...narrowed } = chosen ?? { name: "" };
  const filter = { q, kind: chosen && !chosen.uncategorised ? "EXPENSE" : kind, ...narrowed, ...period, limit: PAGE, offset };
  const page = useQuery({
    queryKey: ["entries", filter],
    queryFn: () => entriesApi.list(filter),
    placeholderData: keepPreviousData,
  });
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
            <Segments
              label="Show"
              options={KINDS}
              value={kind}
              onChange={(next) => {
                setKind(next);
                setOffset(0);
              }}
            />
            <input
              type="search"
              aria-label="Search transactions"
              placeholder="Search payee, note or category"
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setOffset(0);
              }}
            />
          </div>
        )}
      </div>
      <ErrorNote error={page.error} />
      {page.data && !page.data.total && <p className="hint">{q || chosen ? "Nothing matches." : "No transactions in this period."}</p>}
      {!!page.data?.total && (
        <>
          <MoneyTable items={page.data.items} />
          <Pager offset={offset} size={PAGE} total={page.data.total} onChange={setOffset} />
        </>
      )}
    </section>
  );
}
