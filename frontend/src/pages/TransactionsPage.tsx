import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, ChartCandlestick, ChartLine, Gem, Landmark, type LucideIcon, PiggyBank } from "lucide-react";
import type { ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { assetsApi } from "../api/assets";
import type { Id, Paged, PageFilter } from "../api/client";
import { entriesApi } from "../api/entries";
import { stocksApi } from "../api/stocks";
import { type Narrowing, type TransactionCounts, transactionsApi } from "../api/transactions";
import { AddMoney } from "../components/AddMoney";
import { AddTransaction } from "../components/AddTransaction";
import { AssetTransactions } from "../components/AssetTransactions";
import { categoriesIn, useCategories } from "../components/CategoryFields";
import { Choose, ChooseMany } from "../components/Choose";
import { Page } from "../components/Layout";
import { MoneyTable } from "../components/MoneyTable";
import { usePages } from "../components/Pager";
import { Segments } from "../components/Segments";
import { Handoff } from "../components/Skeleton";
import { TradesTable } from "../components/StockTransactions";
import { useTransactionFilters } from "../components/TransactionFilters";
import { TransactionsTable } from "../components/TransactionsTable";
import { Button, Empty, ErrorNote, Field, Title } from "../components/ui";
import { categoryColor, categoryIcon } from "../lib/categoryIcons";
import { assetTransactionsOutline, entriesOutline, of, type Outline, tradesOutline, transactionsOutline } from "../lib/outlines";
import { useKept } from "../lib/place";

type Tab = keyof TransactionCounts;
type Asked = Narrowing & PageFilter;
type Kind<Row> = {
  label: string;
  icon: LucideIcon;
  /** What the filter "Type" offers. */
  types: { value: string; label: string }[];
  load: (asked: Asked, type: string | undefined, categories: Id[]) => Promise<Paged<Row>>;
  outline: Outline<Paged<Row>>;
  /** `marked` is the one somebody was led to. */
  table: (items: Row[], marked?: Id) => ReactNode;
  add: ReactNode;
  empty: { title: string; steps: string[] };
};
/** Keeps what is loaded, outlined and drawn of one kind in step. */
const kind = <Row,>(all: Kind<Row>) => all as Kind<any>;

const ALL = "ALL";
const TRADES = [
  { value: ALL, label: "Bought and sold" },
  { value: "BUY", label: "Bought" },
  { value: "SELL", label: "Sold" },
];
const FLOWS = [
  { value: ALL, label: "In and out" },
  { value: "IN", label: "Paid in" },
  { value: "OUT", label: "Received" },
];
const FROM_BROKER = [
  "Open the contract notes from your broker.",
  "Press “Add transaction” and enter the date, the number of units and the price of each trade.",
  "Splits, bonuses and dividends since then are filled in for you.",
];

const KINDS: Record<Tab, Kind<any>> = {
  bank: kind({
    label: "Bank",
    icon: Landmark,
    types: [
      { value: ALL, label: "All types" },
      { value: "EXPENSE", label: "Expenses" },
      { value: "INCOME", label: "Income" },
      { value: "TRANSFER", label: "Transfers" },
      { value: "CORRECTION", label: "Balance corrections" },
    ],
    load: (asked, type, categories) => entriesApi.list({ ...asked, kind: type, category_id: categories }),
    outline: of(entriesOutline, "transactions"),
    table: (items) => <MoneyTable items={items} />,
    add: <AddMoney />,
    empty: {
      title: "Everything you spend, earn and move is listed here",
      steps: [
        "Add your bank accounts, cards and cash under Accounts.",
        "Press “Add transaction” for each payment, or import a bank statement.",
        "Search the list, or narrow it down with the filters above.",
      ],
    },
  }),
  funds: kind({
    label: "Mutual funds",
    icon: ChartLine,
    types: TRADES,
    load: (asked, type) => transactionsApi.list({ ...asked, txn_type: type }),
    outline: transactionsOutline,
    table: (items, marked) => <TransactionsTable items={items} marked={marked} />,
    add: <AddTransaction start="fund" />,
    empty: {
      title: "Every fund you buy or sell is listed here",
      steps: [
        "Open the statement from your fund house, CAMS or KFintech.",
        "Press “Add transaction” and enter the fund, the date and the amount.",
        "The NAV of that day is filled in. Type your own price if the statement shows another one.",
      ],
    },
  }),
  stocks: kind({
    label: "Stocks",
    icon: ChartCandlestick,
    types: TRADES,
    load: (asked, type) => stocksApi.transactions({ ...asked, kind: "STOCK", txn_type: type }),
    outline: of(tradesOutline, "stocks"),
    table: (items, marked) => <TradesTable showStock items={items} marked={marked} />,
    add: <AddTransaction start="stock" />,
    empty: { title: "Every share you buy or sell is listed here", steps: FROM_BROKER },
  }),
  etfs: kind({
    label: "ETFs",
    icon: ArrowLeftRight,
    types: TRADES,
    load: (asked, type) => stocksApi.transactions({ ...asked, kind: "ETF", txn_type: type }),
    outline: of(tradesOutline, "etfs"),
    table: (items, marked) => <TradesTable showStock items={items} marked={marked} />,
    add: <AddTransaction start="stock" />,
    empty: { title: "Every ETF you buy or sell is listed here", steps: FROM_BROKER },
  }),
  fixed_deposits: kind({
    label: "Fixed deposits",
    icon: PiggyBank,
    types: FLOWS,
    load: (asked, type) => assetsApi.transactions({ ...asked, fixed_deposits: true, direction: type }),
    outline: of(assetTransactionsOutline, "fixed"),
    table: (items, marked) => <AssetTransactions items={items} marked={marked} />,
    add: <AddTransaction start="asset" />,
    empty: {
      title: "What you put into fixed deposits, and what comes back, is listed here",
      steps: [
        "Take the receipt of the deposit, or open it in your bank’s app.",
        "Press “Add asset” and choose the type of fixed deposit.",
        "Interest that is paid out and the money at the end are added to the list.",
      ],
    },
  }),
  other_assets: kind({
    label: "Other assets",
    icon: Gem,
    types: FLOWS,
    load: (asked, type) => assetsApi.transactions({ ...asked, fixed_deposits: false, direction: type }),
    outline: of(assetTransactionsOutline, "other"),
    table: (items, marked) => <AssetTransactions items={items} marked={marked} />,
    add: <AddTransaction start="asset" />,
    empty: {
      title: "Recurring deposits, PPF, gold, bonds and everything else are listed here",
      steps: [
        "Press “Add asset” and choose what you own.",
        "Add later deposits, purchases and sales on its own page.",
        "All of them are listed here together.",
      ],
    },
  }),
};
const TABS = Object.keys(KINDS) as Tab[];

/** A link can lead to one transaction, also from this page. Then everything starts again with what it asks for. */
export function TransactionsPage() {
  return <Transactions key={useLocation().key} />;
}

function Transactions() {
  const [asked] = useSearchParams();
  const kindAsked = TABS.find((item) => item === asked.get("kind"));
  const [tab, setTab] = useKept<Tab>("tab", kindAsked ?? "bank");
  const [type, setType] = useKept("types", {} as Partial<Record<Tab, string>>);
  const [categories, setCategories] = useKept<Id[]>("categories", []);
  const { narrowing, isNarrowed, fields, clear } = useTransactionFilters(asked.get("on"));
  const counts = useQuery({
    queryKey: ["transactions", "counts", narrowing],
    queryFn: () => transactionsApi.counts(narrowing),
    enabled: isNarrowed,
    placeholderData: keepPreviousData,
  });
  const chosen = type[tab] ?? ALL;
  const { types, add } = KINDS[tab];
  const options = useCategoryChoices(tab === "bank" ? chosen : null);
  const wanted = categories.filter((id) => options.some((item) => item.value === id));
  return (
    <Page
      title="Transactions"
      lead="Everything that went in and out. Search it, narrow it down, or delete what is wrong from the menu of its row."
      actions={<span key={tab}>{add}</span>}
    >
      <Segments
        tabs
        label="Kind of transaction"
        value={tab}
        onChange={setTab}
        options={TABS.map((value) => ({
          value,
          label: (
            <>
              {KINDS[value].label} {isNarrowed && counts.data && <span className="count">{counts.data[value]}</span>}
            </>
          ),
        }))}
      />
      {fields(
        <>
          <Field label="Type">
            {(field) => (
              <Choose {...field} value={chosen} choices={types} onChange={(value) => setType({ ...type, [tab]: value })} />
            )}
          </Field>
          {options.length > 0 && (
            <Field label="Categories">
              {(field) => <ChooseMany {...field} all="All categories" values={wanted} choices={options} onChange={setCategories} />}
            </Field>
          )}
        </>,
      )}
      <List
        key={tab}
        tab={tab}
        marked={asked.get("show") ?? undefined}
        narrowing={narrowing}
        type={chosen}
        categories={wanted}
        isNarrowed={isNarrowed || chosen !== ALL || wanted.length > 0}
        onClear={() => {
          clear();
          setType({});
          setCategories([]);
        }}
      />
    </Page>
  );
}

/** The main categories. A transfer or correction has none, and neither has anything outside the bank. */
function useCategoryChoices(type: string | null) {
  const all = useCategories().data ?? [];
  if (type === null || type === "TRANSFER" || type === "CORRECTION") return [];
  return categoriesIn(all, null)
    .filter((item) => !item.is_hidden && (type === ALL || item.kind === type))
    .map((item) => ({ value: item.id, label: item.name, icon: categoryIcon(item, all), color: categoryColor(item, all) }));
}

type ListProps = {
  tab: Tab;
  marked?: Id;
  narrowing: Narrowing;
  type: string;
  categories: Id[];
  isNarrowed: boolean;
  onClear: () => void;
};

function List({ tab, marked, narrowing, type, categories, isNarrowed, onClear }: ListProps) {
  const { label, icon, load, outline, table, empty } = KINDS[tab];
  const page = usePages([`${tab} transactions`, narrowing, type, categories], (paging) =>
    load({ ...narrowing, ...paging }, type === ALL ? undefined : type, categories),
  );
  if (page.error) return <ErrorNote error={page.error} />;
  return (
    <Handoff data={page.data} outline={outline} what="transactions">
      {({ items, total }) =>
        total === 0 && !isNarrowed ? (
          <Empty icon={ArrowLeftRight} {...empty} />
        ) : (
          <section className="card">
            <div className="section-head">
              <Title icon={icon}>{label}</Title>
              <span className="toolbar">
                <span className="hint" aria-live="polite">
                  {total} {isNarrowed ? "found" : "in total"}
                </span>
                {isNarrowed && <Button onClick={onClear}>Clear filters</Button>}
              </span>
            </div>
            {total === 0 ? (
              <p className="hint">Nothing here fits all the filters. Try fewer words, or look at the numbers beside the other tabs.</p>
            ) : (
              table(items, marked)
            )}
            {page.pager}
          </section>
        )
      }
    </Handoff>
  );
}
