/**
 * What a page is drawn with until its data is there. The page itself draws these, so its outline has the same cards,
 * columns and rows as what comes after it, on every screen. None of it is ever shown: `Ghost` puts a grey bar where
 * each text would be. How many rows there were last time is remembered, so the next outline is as long as the page.
 */
import type { Account, AccountType, Planned, StatementLine, Trend } from "../api/accounts";
import type { Activity } from "../api/activity";
import type {
  Asset,
  AssetKind,
  AssetOverview,
  AssetRow,
  AssetTransaction,
  Entry as AssetEntry,
  InterestStep,
  OwnedKind,
  Payment,
} from "../api/assets";
import type { Category, Rule } from "../api/categories";
import type { Paged } from "../api/client";
import type { Entry, Spending, SpendingPart } from "../api/entries";
import type { FamilyState, FamilySummary, InviteView, Level, PrivacyPage, PrivateTransaction } from "../api/family";
import type { Fund, FundDetail, FundFacts, FundHoldingRow, FundPortfolio, RelatedFund } from "../api/funds";
import type { Goal, GoalDetail, GoalKind, GoalLink, GoalList, GoalOf, GoalStatus } from "../api/goals";
import type { Loan } from "../api/loans";
import type { MarketDetail, Period, PriceHistory, WhatIf } from "../api/market";
import type {
  AllocationGroup,
  Analysis,
  ComparedHolding,
  Diversity,
  DiversityCompany,
  FundAnalysis,
  FundCosts,
  FundHolding,
  Holding,
  HoldingLine,
  HoldingPage,
  Inside,
  Insights,
  OpenLot,
  OwnerFund,
  Owners,
  Part as AnalysisPart,
  Sale,
  Slice,
  Summary,
  Timeline,
  Totals,
  UpcomingEvent,
} from "../api/portfolio";
import type { Recurring } from "../api/recurring";
import type { Installment, InstallmentPage, Sip, SipDetail } from "../api/sips";
import type { PrintedLine, StatementGroup, StatementImport } from "../api/statements";
import type { Dividend, HoldingFund, StockDetail, StockFundamentals, StockHolding, StockTransaction } from "../api/stocks";
import type { Transaction } from "../api/transactions";
import type { Wealth, WealthPart, WealthPoint } from "../api/wealth";
import { ACCOUNT_TYPES } from "./accounts";
import { COUNTED, INVESTMENT, isCounted, MUTUAL_FUND, STOCK } from "./assets";
import { isSoon } from "./due";
import { today } from "./format";
import { shortFund } from "./parts";
import type { Found } from "./useFound";

/** How many there are of each thing, and 1 or 0 for what is there or not. Never a name or an amount. */
export type Shape = Record<string, number>;

export type Outline<Data> = {
  /** Under which its shape is remembered. */
  name: string;
  /** For somebody who opens this for the first time. */
  first: Shape;
  measure: (data: Data) => Shape;
  make: (shape: Shape) => Data;
};

const KEY = "page-shapes";
const MOST = 200;

function readShapes(): [string, Shape][] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export const lastShape = <Data>({ name, first }: Outline<Data>): Shape => ({
  ...first,
  ...readShapes().find(([key]) => key === name)?.[1],
});

export function rememberShape<Data>({ name, measure }: Outline<Data>, data: Data) {
  try {
    const shape = measure(data);
    const shapes = readShapes();
    if (JSON.stringify(shapes.find(([key]) => key === name)?.[1]) === JSON.stringify(shape)) return;
    const others = shapes.filter(([key]) => key !== name);
    localStorage.setItem(KEY, JSON.stringify([...others, [name, shape]].slice(-MOST)));
  } catch {
    // The next outline is the usual one then. That must never keep somebody from the page itself.
  }
}

/** The next person starts without them. */
export const forgetShapes = () => localStorage.removeItem(KEY);

/** The same outline, remembered apart for each account, fund or filter. */
export const of = <Data>(outline: Outline<Data>, ...which: unknown[]): Outline<Data> => ({
  ...outline,
  name: `${outline.name} ${JSON.stringify(which)}`,
});

/** Several that are drawn at once. */
export const together = <Data extends Record<string, unknown>>(outlines: { [Key in keyof Data]: Outline<Data[Key]> }): Outline<Data> => {
  const each = Object.entries(outlines) as [string, Outline<any>][];
  return {
    name: each.map(([, { name }]) => name).join(" and "),
    first: Object.assign({}, ...each.map(([key, { first }]) => inside(key, first))),
    measure: (data) => Object.assign({}, ...each.map(([key, { measure }]) => inside(key, measure(data[key])))),
    make: (shape) => Object.fromEntries(each.map(([key, { make }]) => [key, make(only(key, shape))])) as Data,
  };
};

/* ---------- What the outlines are made of ---------- */

const PAGE = 30;
const FAR = "2099-12-31"; // so that nothing is due soon
const SOME = "25000";
const RATIO = "0.286";
const flag = (yes: unknown) => (yes ? 1 : 0);

const many = <Row>(count: number, make: (index: number) => Row, most = PAGE): Row[] =>
  Array.from({ length: Math.min(count, most) }, (_, index) => make(index));

/** How much room a text takes. */
const long = (text: string | null | undefined) => text?.trimEnd().length ?? 0;
const FILLER = "Name of the thing that was there last time and will be there again, with some more words after it. ";
/** Some text of this length. */
const words = (length: number) =>
  FILLER.repeat(Math.ceil(length / FILLER.length))
    .slice(0, length)
    .replace(/ $/, "s");

/** What each row looked like: how long its texts were, and what it had. */
const looksOf = <Row>(rows: Row[], look: (row: Row) => Shape, of = ""): Shape =>
  Object.assign({}, ...rows.slice(0, MOST).map((row, index) => inside(`${of}${index}`, look(row))));
const inside = (key: string, shape: Shape): Shape =>
  Object.fromEntries(Object.entries(shape).map(([name, count]) => [`${key}.${name}`, count]));
const only = (key: string, shape: Shape): Shape =>
  Object.fromEntries(
    Object.entries(shape)
      .filter(([name]) => name.startsWith(`${key}.`))
      .map(([name, count]) => [name.slice(key.length + 1), count]),
  );
/** The spaces at the end aren't seen, and keep two names apart. */
const named = (look: Shape, index: number, first: string) => (look.name ? words(look.name) + " ".repeat(index) : first);

/** How long an amount is, because long ones leave less room for the names beside them. */
const digits = (amount: string) => String(Math.trunc(Math.abs(Number(amount)))).length;
const ofDigits = (count: number | undefined, first: string) => (count ? "5".padEnd(count, "0") : first);

/** Each one different, because lists and graphs tell their parts apart by name. */
const pick = (names: string[], index: number) => names[index % names.length] + " ".repeat(Math.floor(index / names.length));
const FUNDS = ["Large Cap Fund - Direct Plan - Growth", "Flexi Cap Fund - Direct Plan - Growth Option", "Small Cap Fund - Direct Plan"];
const WORDS = ["Food and drinks", "Transport", "Shopping", "Bills and utilities", "Health", "Entertainment", "Education"];
const COMPANIES = ["Private Bank", "Software Services", "Motors", "Consumer Products", "Energy", "Telecom", "Pharmaceuticals"];
const fund = (index: number) => pick(FUNDS, index);
const word = (index: number) => pick(WORDS, index);
const company = (index: number) => pick(COMPANIES, index);

type Looks<Row> = (row: Row) => Shape;

/** Whether a purchase has a line below its amount, with what was invested after stamp duty. */
const dutyOf = (row: { amount: string; invested: string | null }): Shape => ({
  duty: flag(row.invested !== null && Number(row.invested) !== Number(row.amount)),
});
const investedOf5000 = (look: Shape) => (look.duty === 0 ? "5000" : "4999.75");

const byName = (row: { name: string | null }): Shape => ({ name: long(row.name) });

/** `look` says what of a row is remembered, and `make` gets it back. Without it all rows are alike. */
function listOf<Row>(name: string, first: number, make: (index: number, look: Shape) => Row, look?: Looks<Row>): Outline<Paged<Row>> {
  return {
    name,
    first: { total: first, rows: first },
    measure: ({ total, items }) => ({ total, rows: items.length, ...(look && looksOf(items, look)) }),
    make: (shape) => ({
      total: shape.total,
      items: many(Math.min(shape.total, shape.rows), (index) => make(index, only(`${index}`, shape))),
    }),
  };
}

/* ---------- Accounts and everyday money ---------- */

const soonOr = (soon: number | undefined) => (soon ? today() : FAR);

const account = (type: AccountType, index: number, look: Shape = {}): Account => ({
  id: `${index}`,
  type,
  name: look.name ? words(look.name) : "Bank account",
  bank: look.bank ? words(look.bank) : type === "CASH" || look.name ? null : "HDFC Bank",
  last4: (look.name ? look.last4 : type !== "CASH") ? "1111" : null,
  color: "#262626",
  upi_ids: [],
  opening_balance: SOME,
  opened_on: today(),
  low_balance: null,
  credit_limit: type === "CREDIT_CARD" ? "100000" : null,
  statement_day: type === "CREDIT_CARD" ? 1 : null,
  due_day: type === "CREDIT_CARD" ? 1 : null,
  card_shows: "OWED",
  closed_on: null,
  balance: (look.name ? look.owed : type === "CREDIT_CARD") ? `-${SOME}` : SOME,
  available: SOME,
  next_due: (look.name ? look.due : type === "CREDIT_CARD") ? soonOr(look.soon) : null,
  is_low: !!look.low,
  last_used: false,
});

const TYPES = ACCOUNT_TYPES.map((item) => item.value);
const lookOfAccount = (data: Account): Shape => ({
  type: TYPES.indexOf(data.type),
  name: long(data.name),
  bank: long(data.bank),
  last4: flag(data.last4),
  owed: flag(Number(data.balance) < 0),
  due: flag(data.next_due),
  soon: flag(isSoon(data.next_due)),
  low: flag(data.is_low),
  closed: flag(data.closed_on),
});
export const accountsOutline: Outline<Account[]> = {
  name: "accounts",
  first: { count: 3, "0.type": TYPES.indexOf("SAVINGS"), "1.type": TYPES.indexOf("CREDIT_CARD"), "2.type": TYPES.indexOf("CASH") },
  measure: (accounts) => ({ count: accounts.length, ...looksOf(accounts, lookOfAccount) }),
  make: (shape) =>
    many(shape.count, (index) => {
      const look = only(`${index}`, shape);
      return { ...account(TYPES[look.type], index, look), closed_on: look.closed ? today() : null };
    }),
};

export const accountOutline = (id: string): Outline<Account> => ({
  name: `account ${id}`,
  first: { type: TYPES.indexOf("SAVINGS"), upi: 0, closed: 0 },
  measure: (data) => ({ ...lookOfAccount(data), upi: long(data.upi_ids.join(", ")) }),
  make: (look) => ({
    ...account(TYPES[look.type], 0, look),
    id,
    upi_ids: look.upi ? [words(look.upi)] : [],
    closed_on: look.closed ? today() : null,
  }),
});

export const trendOutline: Outline<Trend> = {
  name: "trend",
  first: { added: 0 },
  measure: (data) => ({ added: flag(Number(data.added)) }),
  make: ({ added }) => ({
    points: [{ date: today(), balance: 1 }],
    now: "250000",
    before: SOME,
    added: added ? SOME : "0",
    change: SOME,
  }),
};

export const historyOutline: Outline<{ date: string; balance: number }[]> = {
  name: "history",
  first: { any: 1 },
  measure: (data) => ({ any: flag(data.length) }),
  make: ({ any }) => (any ? [{ date: today(), balance: 1 }] : []),
};

const part = (index: number, look: Shape = {}): SpendingPart => ({
  ref: `${index}`,
  name: named(look, index, word(index)),
  amount: look.name && !look.amount ? "0" : "25000",
  share: 0.1,
  previous: look.name && !look.previous ? "0" : "25000",
  parts: look.name && !look.parts ? [] : [{ ...part0, ref: "0" }],
});
const part0: SpendingPart = { ref: "0", name: "Part", amount: "2500", share: 1, previous: "2500", parts: [] };
const lookOfPart = (data: SpendingPart): Shape => ({
  name: long(data.name),
  amount: flag(Number(data.amount)),
  previous: flag(Number(data.previous)),
  parts: flag(data.parts?.length),
});

const SPLITS = ["by_category", "by_account", "by_payee"] as const;
export const spendingOutline: Outline<Spending> = {
  name: "spending",
  first: { total: 1, previous: 1, by_category: 6, by_account: 2, by_payee: 6 },
  measure: (data) => ({
    total: flag(Number(data.total)),
    previous: flag(Number(data.previous)),
    ...Object.assign({}, ...SPLITS.map((key) => ({ [key]: data[key].length, ...looksOf(data[key], lookOfPart, key) }))),
  }),
  make: (shape) => {
    const parts = (key: (typeof SPLITS)[number]) => many(shape[key], (index) => part(index, only(`${key}${index}`, shape)));
    return {
      since: today(),
      until: today(),
      previous_since: today(),
      previous_until: today(),
      total: shape.total ? "250000" : "0",
      previous: shape.previous ? "200000" : "0",
      count: 1,
      step: "DAY",
      points: [{ date: today(), amount: 1 }],
      by_category: parts("by_category"),
      by_payee: parts("by_payee"),
      by_account: parts("by_account"),
    };
  },
};

const lookOfEntry = (data: Entry): Shape => ({
  name: long(data.payee ?? data.to_account_name ?? data.note),
  account: long(data.account_name),
  sub: long(data.subcategory_name),
  note: data.payee ? long(data.note) : 0,
  asks: flag(!data.category_id && (data.kind === "EXPENSE" || data.kind === "INCOME")),
  recurring: flag(data.source === "RECURRING"),
});
const entry = (index: number, look: Shape = {}): Entry => ({
  id: `${index}`,
  kind: "EXPENSE",
  account_id: "",
  account_name: look.account ? words(look.account) : "Bank account",
  to_account_id: null,
  to_account_name: null,
  entry_date: today(),
  entry_time: null,
  amount: "450",
  payee: look.name ? words(look.name) : "Name of the shop",
  category_id: look.asks ? null : "0",
  category_name: look.asks ? null : "Food and drinks",
  subcategory_name: look.sub ? words(look.sub) : null,
  category_options: [],
  note: look.note ? words(look.note) : null,
  source: look.recurring ? "RECURRING" : "TYPED",
});
export const entriesOutline = listOf("entries", 8, entry, lookOfEntry);

const planned = listOf<Planned>(
  "planned",
  3,
  (index, look) => ({
    kind: "SIP",
    name: named(look, index, fund(index)),
    on: soonOr(look.soon),
    amount: "5000",
    is_estimate: false,
    ref: `${index}`,
    account_id: "",
    account_name: "Bank account",
    issuer: null,
    isin: null,
    category_id: null,
  }),
  (row) => ({ ...byName(row), soon: flag(isSoon(row.on)) }),
);
export const plannedOutline: Outline<Paged<Planned> & { month: string }> = {
  ...planned,
  make: (shape) => ({ ...planned.make(shape), month: SOME }),
};

const recurring = listOf<Recurring>(
  "recurring",
  4,
  (index, look) => ({
    kind: look.other ? "SIP" : "PAYMENT",
    ref: `${index}`,
    name: named(look, index, word(index)),
    into: look.into ? words(look.into) : null,
    amount: "5000",
    is_estimate: false,
    is_deducted: !look.by_hand,
    frequency: look.often ? words(look.often) : "Every month",
    next_date: soonOr(look.soon),
    status: look.resting ? "PAUSED" : "ACTIVE",
    account_id: "",
    account_name: look.account ? words(look.account) : "Bank account",
    issuer: null,
    isin: null,
    plan: look.other
      ? null
      : {
          id: `${index}`,
          category_id: null,
          note: null,
          investment_id: null,
          loan_id: null,
          interval_count: 1,
          interval_unit: "MONTH",
          repeat_on: "SAME_DAY",
          end_date: look.ends ? FAR : null,
          paid_count: 2,
        },
  }),
  (row) => ({
    ...byName(row),
    other: flag(row.kind !== "PAYMENT"),
    into: long(row.into),
    by_hand: flag(!row.is_deducted),
    often: long(row.frequency),
    soon: flag(isSoon(row.next_date)),
    resting: flag(row.status !== "ACTIVE"),
    account: long(row.account_name),
    ends: flag(row.plan?.end_date),
  }),
);
export const recurringOutline: Outline<Paged<Recurring> & { month: string }> = {
  ...recurring,
  make: (shape) => ({ ...recurring.make(shape), month: SOME }),
};

export const statementOutline = listOf<StatementLine>(
  "statement",
  8,
  (index, look) => ({
    on: today(),
    amount: "-450",
    balance: SOME,
    label: look.name ? words(look.name) : "Name of the shop",
    source: "ENTRY",
    ref: `${index}`,
    is_recurring: !!look.recurring,
    entry: look.name && !look.entry ? null : entry(index, look),
  }),
  (row) => ({
    ...(row.entry && { ...lookOfEntry(row.entry), asks: 0, entry: 1 }),
    name: long(row.label),
    recurring: flag(row.is_recurring),
  }),
);

/* ---------- Goals ---------- */

const GOAL_STATES: GoalStatus[] = ["ON_TRACK", "NEARLY", "BEHIND", "NOTHING_LINKED", "DONE"];
const HOUSE: GoalKind = "HOUSE";

const goal = (index: number, look: Shape): Goal & { id: string } => ({
  id: `${index}`,
  kind: HOUSE,
  name: named(look, index, "The goal"),
  target_amount: "1000000",
  target_date: FAR,
  inflation: "6",
  monthly: look.monthly ? SOME : "0",
  monthly_in: "DEBT",
  priced_on: today(),
  done_on: look.status === GOAL_STATES.indexOf("DONE") ? today() : null,
  status: GOAL_STATES[look.status ?? 0],
  is_due: !!look.due,
  target: "1300000",
  now: "250000",
  each_month: SOME,
  expected: "1200000",
  low: "1100000",
  high: "1400000",
  reached: "0.9",
  more_each_month: look.more ? SOME : null,
  enough_on: look.later ? FAR : null,
  sold: look.sold ?? 0,
});
const lookOfGoal = (data: Goal): Shape => ({
  name: long(data.name),
  status: GOAL_STATES.indexOf(data.status),
  monthly: flag(Number(data.monthly)),
  due: flag(data.is_due),
  more: flag(data.more_each_month),
  later: flag(data.enough_on),
  sold: data.sold,
});

const goals = listOf<Goal & { id: string }>("goals", 0, goal, lookOfGoal);
export const goalsOutline: Outline<GoalList> = {
  ...goals,
  measure: (data) => ({ ...goals.measure(data), running: data.running, missing: flag(Number(data.more_each_month)) }),
  make: (shape) => ({
    ...goals.make(shape),
    running: shape.running ?? 1,
    on_track: 1,
    more_each_month: shape.missing ? SOME : "0",
    invested: "250000",
    without_goal: SOME,
  }),
};
export const topGoalsOutline: Outline<GoalList> = { ...goalsOutline, name: "top goals" };

const goalLink = (index: number, look: Shape): GoalLink => ({
  id: `${index}`,
  asset_type: "MUTUAL_FUND",
  ref: `${index}`,
  name: named(look, index, fund(index)),
  detail: look.detail ? words(look.detail) : "Flexi Cap Fund",
  share: "50",
  amount: null,
  counts_regular: true,
  value: SOME,
  each_month: SOME,
  rate: "10",
  rate_is_own: false,
  matures_on: null,
  is_gone: false,
  sold: look.sold ? SOME : null,
});
export const goalOutline = (id: string): Outline<GoalDetail> => ({
  name: `goal ${id}`,
  first: { links: 1, graph: 1, past: 1 },
  measure: (data) => ({
    ...lookOfGoal(data),
    links: data.links.length,
    graph: flag(data.points.length > 1),
    past: flag(data.past),
    ...looksOf(data.links, (link) => ({ name: long(link.name), detail: long(link.detail), sold: flag(link.sold) }), "link"),
  }),
  make: (shape) => ({
    ...goal(0, shape),
    id,
    links: many(shape.links, (index) => goalLink(index, only(`link${index}`, shape))),
    points: many(shape.graph ? 2 : 0, () => ({ date: today(), low: 1, expected: 1, high: 1, target: 1 })),
    past: shape.past ? { index: "Nifty 50", years: 5, low: 0.05, middle: 0.12, high: 0.18, since: today() } : null,
  }),
});

export const goalsOfOutline = (ref: string): Outline<GoalOf[]> => ({
  name: `goals of ${ref}`,
  first: { count: 0 },
  measure: (data) => ({ count: data.length }),
  make: ({ count }) => many(count, (index) => ({ id: `${index}`, name: "The goal", kind: HOUSE, share: "50" })),
});

/* ---------- Categories, rules and statements ---------- */

export const rulesOutline = listOf<Rule>("rules", 0, (index) => ({
  id: `${index}`,
  kind: "EXPENSE",
  match: "KEYWORD",
  text: "Name of the shop",
  category_id: "0",
  category_name: "Food and drinks",
  subcategory_name: "Groceries",
  used: 10,
}));

export const categoriesOutline: Outline<Category[]> = {
  name: "categories",
  first: { count: 24 },
  measure: (data) => {
    const mains = data.filter((item) => !item.parent_id && !item.is_hidden);
    const insideOf = (main: Category) => data.filter((item) => item.parent_id === main.id && !item.is_hidden);
    const look = (main: Category) => ({
      name: long(main.name),
      parts: long(
        insideOf(main)
          .map((item) => item.name)
          .join(", "),
      ),
    });
    return { count: mains.length, ...looksOf(mains, look) };
  },
  make: (shape) =>
    many(
      shape.count,
      (index) => {
        const look = only(`${index}`, shape);
        const main = { id: `${index}`, parent_id: null, key: null, name: named(look, index, word(index)), is_hidden: false };
        const parts = look.name ? look.parts : 45;
        return [main, ...(parts ? [{ ...main, id: `${index} 0`, parent_id: main.id, name: words(parts) }] : [])];
      },
      MOST,
    ).flat(),
};

const imported = (index: number): StatementImport => ({
  id: `${index}`,
  account_id: "",
  account_name: "Bank account",
  file_name: "statement-of-the-month.pdf",
  status: "SAVED",
  since: today(),
  until: FAR,
  created_at: today(),
  lines: 40,
  unread: 0,
  breaks: 0,
  has_balance: true,
  closing_balance: null,
  names_account: true,
  money_in: SOME,
  money_out: SOME,
  asks: 0,
  counts: { ASK: 0, SORTED: 10, KNOWN: 10, IMPORTED: 0, LEFT_OUT: 0 },
  can_start_here: false,
  starts_here: false,
  account_starts: today(),
  duplicates: 0,
  kosh_balance: null,
});
export const statementsOutline = listOf("statements", 3, imported);

export const importOutline = (id: string): Outline<StatementImport> => ({
  name: `statement-import ${id}`,
  first: { review: 1, asks: 2, balance: 1 },
  measure: (data) => ({ review: flag(data.status === "REVIEW"), asks: data.asks, balance: flag(data.has_balance) }),
  make: ({ review, asks, balance }) => ({
    ...imported(0),
    id,
    status: review ? "REVIEW" : "SAVED",
    asks,
    has_balance: !!balance,
    counts: { ASK: asks, SORTED: 10, KNOWN: 10, IMPORTED: 0, LEFT_OUT: 0 },
    duplicates: 0,
  }),
});

const group = (index: number): StatementGroup => ({
  kind: "EXPENSE",
  payee: "Name of the shop",
  category_id: "0",
  category_name: "Food and drinks",
  subcategory_name: "Groceries",
  other_account_id: null,
  note: null,
  same_as: "Name of the shop",
  key: `${index}`,
  is_in: false,
  count: 1,
  total: "450",
  since: today(),
  until: today(),
  is_mixed: false,
  notes_differ: false,
  reason: "",
  sample: "UPI/123456789012/NAME OF THE SHOP",
});
export const groupsOutline = listOf("statement-groups", 5, group);
export const linesOutline = listOf<PrintedLine>("statement-lines", 10, (index) => ({
  ...group(index),
  id: `${index}`,
  line_date: today(),
  description: "UPI/123456789012/NAME OF THE SHOP",
  amount: "450",
  is_left_out: false,
  part: "SORTED",
  balance: SOME,
  group: group(index),
}));

/* ---------- Activity ---------- */

export const activityOutline = listOf<Activity>(
  "activity",
  8,
  (index, look) => ({
    id: `${index}`,
    about: "FUND",
    title: words(look.title ?? 55),
    detail: words(look.detail ?? 24) || null,
    by_app: !!look.app,
    on: `${today()}T10:00:00Z`,
    undone_on: look.undone ? today() : null,
    can_undo: !(look.undone || look.app || look.back),
    can_put_back: !!look.back,
    place: null,
  }),
  (item) => ({
    title: long(item.title),
    detail: long(item.detail),
    app: flag(item.by_app),
    undone: flag(item.undone_on),
    back: flag(item.can_put_back),
  }),
);

/* ---------- Wealth and loans ---------- */

const KINDS = [MUTUAL_FUND, "SAVINGS", STOCK, INVESTMENT, "SALARY", "CASH", "WALLET", "CURRENT", "CREDIT_CARD"];

export const wealthOutline: Outline<Wealth> = {
  name: "wealth",
  first: { owned: 4, owed: 1, attention: 1, added: 0 },
  measure: (data) => ({
    owned: new Set(data.parts.filter((item) => Number(item.value) > 0).map((item) => item.kind)).size,
    owed: data.parts.filter((item) => Number(item.value) < 0).length,
    attention: data.attention.length,
    added: flag(Number(data.newly_added)),
  }),
  make: ({ owned, owed, attention, added }) => {
    const piece = (index: number): WealthPart => ({
      group: "ACCOUNTS",
      kind: KINDS[index],
      ref: `${index}`,
      name: "Bank account",
      value: SOME,
    });
    return {
      total: "2500000",
      accounts: "250000",
      investments: "250000",
      cards: owed ? SOME : "0",
      loans: "0",
      change: SOME,
      newly_added: added ? SOME : "0",
      month: { since: today(), income: SOME, spent: SOME, invested: SOME, left: SOME },
      parts: [
        ...many(Math.min(owned, KINDS.length), piece),
        ...many(owed, (index): WealthPart => ({ ...piece(0), group: "CARDS", ref: `owed ${index}`, value: `-${SOME}` })),
      ],
      attention: many(attention, (index) => ({
        kind: "SIP",
        text: "The next payment, with its name, its amount and its date",
        is_urgent: false,
        ref: `${index}`,
      })),
    };
  },
};

export const wealthTimelineOutline: Outline<WealthPoint[]> = {
  name: "wealth-timeline",
  first: { any: 1, accounts: 1, investments: 1, owed: 1 },
  measure: (data) => ({
    any: flag(data.length),
    accounts: flag(data.some((point) => point.accounts)),
    investments: flag(data.some((point) => point.investments)),
    owed: flag(data.some((point) => point.owed)),
  }),
  make: ({ any, accounts, investments, owed }) =>
    any ? [{ date: today(), total: 1, accounts: accounts ? "1" : "", investments, owed }] : [],
};

export const loansOutline: Outline<Loan[]> = {
  name: "loans",
  first: { count: 0 },
  measure: (data) => ({ count: data.length }),
  make: ({ count }) =>
    many(count, (index) => ({
      id: `${index}`,
      name: "Home loan",
      lender: "Name of the bank",
      emi: SOME,
      emi_day: 1,
      account_id: "",
      account_name: "Bank account",
      owed: "2500000",
      updated_on: today(),
      next_due: FAR,
    })),
};

/* ---------- Investments ---------- */

const totals: Totals = {
  invested: "250000",
  value: "250000",
  unrealised_gain: SOME,
  realised_gain: "0",
  income: "0",
  total_gain: SOME,
  gain_ratio: RATIO,
  yearly_return: 0.286,
};

const shapeOfSummary = (data: Summary): Shape => ({
  holdings: data.holding_count,
  ...Object.fromEntries(Object.keys(data.by_asset_type).map((kind) => [`has ${kind}`, 1])),
  sales: flag(Number(data.total.realised_gain)),
  income: flag(Number(data.total.income)),
});
const makeSummary = ({ holdings, sales, income, ...others }: Shape): Summary => ({
  total: { ...totals, realised_gain: sales ? SOME : "0", income: income ? SOME : "0" },
  holding_count: holdings,
  by_asset_type: Object.fromEntries(
    Object.keys(others)
      .filter((key) => key.startsWith("has ") && others[key])
      .map((key) => [key.slice(4), totals]),
  ),
});

/** Of one kind of investment, or of all of them. */
export const summaryOutline = (kind?: string): Outline<Summary> => ({
  name: `summary ${kind ?? "all"}`,
  first: { holdings: 5, sales: 0, income: 0 },
  measure: (data) => ({ ...shapeOfSummary(data), known: 1 }),
  // Until something is known about them, there are some
  make: ({ known, ...shape }) => makeSummary(known ? shape : { ...shape, [`has ${kind ?? MUTUAL_FUND}`]: 1 }),
});

const holding = (index: number, look: Shape = {}): Holding => ({
  asset_type: MUTUAL_FUND,
  ref: `${index}`,
  key: `${index}`,
  name: named(look, index, fund(index)),
  category: look.category ? words(look.category) : "Flexi Cap Fund",
  issuer: "Fund house",
  units: "1234.567",
  price: "123.4567",
  price_date: today(),
  invested: ofDigits(look.invested, "50000"),
  value: ofDigits(look.value, "50000"),
  realised_gain: "0",
  income: "0",
  total_gain: ofDigits(look.gain, "5000"),
  gain_ratio: RATIO,
  yearly_return: 0.286,
  share: RATIO,
  is_open: true,
  trend: [0, 1],
  holders: [{ member_id: "0", name: "First Last", value: "50000" }],
});

export const holdingsOutline: Outline<HoldingPage> = {
  name: "holdings",
  first: { total: 5, rows: 5, held: 5, categories: 2 },
  measure: ({ total, held, categories, items }) => ({
    total,
    rows: items.length,
    held,
    categories: categories.length,
    ...looksOf(items, (row) => ({
      ...byName(row),
      category: long(row.category),
      invested: digits(row.invested),
      value: digits(row.value),
      gain: digits(row.total_gain),
    })),
  }),
  make: ({ total, rows, held, categories, ...shape }) => ({
    total,
    held,
    categories: many(categories, word),
    items: many(rows, (index) => holding(index, only(`${index}`, shape))),
  }),
};

export const upcomingOutline: Outline<Paged<UpcomingEvent> & { soon: number; overdue: number }> = {
  name: "upcoming",
  first: { total: 2, soon: 0, overdue: 0 },
  measure: ({ total, soon, overdue, items }) => ({
    total,
    soon,
    overdue,
    ...looksOf(items, (row) => ({ ...byName(row), soon: flag(isSoon(row.on)) })),
  }),
  make: ({ total, soon, overdue, ...shape }) => ({
    total,
    soon,
    overdue,
    items: many(total, (index) => ({
      what: "SIP",
      ref: `${index}`,
      name: named(only(`${index}`, shape), index, fund(index)),
      detail: "Every month",
      on: soonOr(shape[`${index}.soon`]),
      amount: "5000",
      is_estimate: false,
    })),
  }),
};

const slice =
  (name: (index: number) => string) =>
  (index: number): Slice => ({ name: name(index), value: SOME, share: "0.1" });

/** The largest ones by name, and the rest as one. */
export const slicesOutline: Outline<Slice[]> = {
  name: "slices",
  first: { count: 7 },
  measure: (data) => ({ count: data.length, ...looksOf(data, byName) }),
  make: (shape) =>
    many(
      shape.count,
      slice((index) => named(only(`${index}`, shape), index, company(index))),
    ),
};

const GROUPS = ["asset_type", "category", "issuer", "holding"] as const satisfies readonly AllocationGroup[];
export const allocationOutline: Outline<Record<AllocationGroup, Slice[]>> = {
  name: "allocation",
  first: { asset_type: 3, category: 5, issuer: 5, holding: 5 },
  measure: (data) => Object.assign({}, ...GROUPS.map((key) => ({ [key]: data[key].length, ...looksOf(data[key], byName, key) }))),
  make: (shape) => {
    const slices = (key: AllocationGroup, first: (index: number) => string) =>
      many(
        shape[key],
        slice((index) => named(only(`${key}${index}`, shape), index, first(index))),
      );
    return {
      asset_type: slices("asset_type", word),
      category: slices("category", word),
      issuer: slices("issuer", company),
      holding: slices("holding", fund),
    };
  },
};

export const timelineOutline: Outline<Timeline> = {
  name: "timeline",
  first: { any: 1, index: 1, at_once: 0 },
  measure: (data) => ({
    any: flag(data.points.length),
    index: flag(data.benchmarks.some((item) => item.available && item.key !== "LUMP_SUM")),
    at_once: flag(data.benchmarks.some((item) => item.available && item.key === "LUMP_SUM")),
  }),
  make: ({ any, index, at_once }) => ({
    points: any ? [{ date: today(), invested: 1, value: 1, benchmarks: {} }] : [],
    period: {
      start: today(),
      end: today(),
      start_value: SOME,
      end_value: SOME,
      added: SOME,
      gain: SOME,
      gain_ratio: RATIO,
    },
    benchmarks: [
      { key: "NIFTY50", name: "Nifty 50", available: !!index, value: SOME, yearly_return: 0.286 },
      ...(at_once ? [{ key: "LUMP_SUM", name: "All at once", available: true, value: SOME, yearly_return: 0.286 }] : []),
    ],
  }),
};

/** One investment alone has no such graph, so the first time there is none. */
export const comparedOutline: Outline<ComparedHolding[]> = {
  name: "compared",
  first: { count: 2 },
  measure: (data) => ({ count: data.length, ...looksOf(data, byName) }),
  make: ({ count, ...shape }) =>
    many(count, (index) => ({
      name: named(only(`${index}`, shape), index, fund(index)),
      ref: `${index}`,
      asset_type: "",
      points: [{ date: today(), value: 1, gain: Number(RATIO) }],
      period: timelineOutline.make({ any: 1 }).period,
    })),
};

export const linesOfHoldings: Outline<HoldingLine[]> = {
  name: "by-holding",
  first: { count: 0 },
  measure: (data) => ({ count: data.length }),
  make: ({ count }) =>
    many(count, (index) => ({ name: fund(index), ref: `${index}`, asset_type: null, points: [{ date: today(), value: 1 }] })),
};

export const insightsOutline: Outline<Insights> = {
  name: "insights",
  first: { companies: 5, sectors: 5 },
  measure: (data) => ({ companies: data.companies.length, sectors: data.sectors.length }),
  make: ({ companies, sectors }) => ({
    funds: 1,
    funds_known: 1,
    month: today().slice(0, 7),
    company_count: 100,
    effective_companies: 50,
    companies: many(companies, slice(company)),
    sectors: many(sectors, slice(word)),
    market_cap: { large: 0.5, mid: 0.3, small: 0.2, other: 0 },
    overlap: null,
    risk: { volatility: 0.1, deepest_fall: 0.1, level: "MODERATE" },
    compared_funds: 1,
    lagging: [],
    health: { score: 75, parts: many(4, (index) => ({ name: word(index), score: 75, detail: "What this part of the score says" })) },
  }),
};

export const fundCostsOutline: Outline<FundCosts> = {
  name: "fund costs",
  first: { known: 1 },
  measure: ({ yearly_cost }) => ({ known: flag(yearly_cost !== null) }),
  make: ({ known }) => ({ funds: [], fund_count: 0, yearly_cost: known ? "2500" : null, expense_ratio: known ? 0.75 : null }),
};

const PARTS = ["kinds", "instruments", "sizes", "debt", "indexes"] as const;
export const analysisOutline: Outline<Analysis> = {
  name: "analysis",
  first: { kinds: 3, instruments: 2, sizes: 4, debt: 1, indexes: 0 },
  measure: (data) => Object.fromEntries(PARTS.map((key) => [key, data[key].length])),
  make: (shape) => {
    const parts = (count: number, name: (index: number) => string): AnalysisPart[] =>
      many(count, (index) => ({ name: name(index), value: SOME, invested: SOME, count: 10 }));
    return {
      value: SOME,
      invested: SOME,
      // The ring of shares needs to find this one
      kinds: parts(shape.kinds, (index) => (index ? word(index) : "Equity")),
      instruments: parts(shape.instruments, word),
      sizes: parts(shape.sizes, (index) => ["Large", "Mid", "Small", "Other"][index]),
      debt: parts(shape.debt, word),
      indexes: parts(shape.indexes, word),
      funds: 1,
      funds_known: 1,
      month: today().slice(0, 7),
      credit: "Capital Friends",
      credit_url: "https://capitalfriends.in",
    };
  },
};

export const fundAnalysisOutline: Outline<FundAnalysis> = {
  name: "fund analysis",
  first: { funds: 3, overlaps: 2, "inside.kinds": 3, "insights.companies": 5, "insights.sectors": 5 },
  measure: ({ funds, overlaps, inside: parts, insights }) => ({
    funds: funds.length,
    overlaps: overlaps.length,
    ...inside("inside", analysisOutline.measure(parts)),
    ...inside("insights", insightsOutline.measure(insights)),
    ...looksOf(funds, byName),
    ...looksOf(overlaps, ({ first, second }) => ({ first: long(first), second: long(second) }), "pair"),
  }),
  make: ({ funds, overlaps, ...shape }) => ({
    inside: analysisOutline.make({ ...analysisOutline.first, ...only("inside", shape) }),
    insights: insightsOutline.make({ ...insightsOutline.first, ...only("insights", shape) }),
    funds: many(funds, (index) => ({
      ref: `${index}`,
      name: named(only(`${index}`, shape), index, fund(index)),
      invested: SOME,
      value: SOME,
      day_change: "500",
      day_change_ratio: RATIO,
      yearly_return: 0.12,
    })),
    overlaps: many(overlaps, (index) => ({
      first: words(shape[`pair${index}.first`] ?? 24) + " ".repeat(index), // told apart by name
      second: words(shape[`pair${index}.second`] ?? 24),
      share: 0.3,
    })),
  }),
};

export const diversityOutline: Outline<Diversity> = {
  name: "diversity",
  first: { score: 1, good: 2, bad: 3, items: 3, pairs: 3, kinds: 3, sizes: 3, industries: 6, largest: 6 },
  measure: (data) => ({
    score: flag(data.score !== null),
    good: data.parts.filter((part) => part.is_good).length,
    bad: data.parts.filter((part) => !part.is_good).length,
    items: data.items.length,
    pairs: data.pairs.length,
    kinds: data.kinds.length,
    sizes: data.sizes.length,
    industries: data.industries.length,
    largest: data.largest.length,
    ...looksOf(data.parts, ({ name, detail, is_good }) => ({ name: long(name), detail: long(detail), good: flag(is_good) }), "part"),
    ...looksOf(data.items, byName, "item"),
    ...looksOf(data.pairs, ({ first, second }) => ({ first: long(first.name), second: long(second.name) }), "pair"),
    ...looksOf(data.kinds, byName, "kind"),
    ...looksOf(data.industries, byName, "industry"),
    ...looksOf(data.largest, byName, "largest"),
  }),
  make: (shape) => {
    const slices = (count: number, key: string) =>
      many(count, (index) => slice((place) => named(only(`${key}${place}`, shape), place, company(place)))(index));
    return {
      score: shape.score ? 60 : null,
      parts: many(shape.good + shape.bad, (index) => ({
        key: `${index}`,
        name: named(only(`part${index}`, shape), index, word(index)),
        score: 60,
        counts_for: 0.2,
        detail: words(shape[`part${index}.detail`] ?? 90),
        how: "",
        is_good: !!(shape[`part${index}.good`] ?? flag(index < shape.good)),
      })),
      amount: SOME,
      items: many(shape.items, (index) => ({
        key: `${index}`,
        name: named(only(`item${index}`, shape), index, fund(index)),
        is_owned: true,
        amount: SOME,
        share: RATIO,
        companies: 50,
        only_here: 0.3,
        is_known: true,
      })),
      item_count: shape.items,
      funds: 1,
      funds_known: 1,
      month: today().slice(0, 7),
      company_count: 100,
      shared_count: 20,
      shared_money: 0.5,
      effective_companies: 40,
      average_overlap: 0.2,
      pairs: many(shape.pairs, (index) => ({
        first: { key: `${index}`, name: words(shape[`pair${index}.first`] ?? 24) },
        second: { key: `${index + 1}`, name: words(shape[`pair${index}.second`] ?? 24) },
        share: 0.3,
        companies: 20,
      })),
      pair_count: shape.pairs,
      largest: slices(shape.largest, "largest"),
      kinds: slices(shape.kinds, "kind"),
      sizes: slices(shape.sizes, "size"),
      industries: slices(shape.industries, "industry"),
      credit: "Capital Friends",
      credit_url: "https://capitalfriends.in",
    };
  },
};

export const diversityCompaniesOutline = listOf<DiversityCompany>(
  "diversity-companies",
  10,
  (index, look) => ({
    name: named(look, index, company(index)),
    isin: `${index}`,
    industry: "Name of the industry",
    amount: SOME,
    share: RATIO,
    holders: many(look.holders ?? 2, (place) => ({ name: words(look[`${place}.name`] ?? 24), weight: 0.055 })),
    holder_count: (look.holders ?? 2) + (look.more ?? 0),
  }),
  (row) => ({
    ...byName(row),
    holders: row.holders.length,
    more: flag(row.holder_count > row.holders.length),
    // Without the plan, as the list shows them
    ...looksOf(row.holders, ({ name }) => ({ name: long(shortFund(name)) })),
  }),
);

export const insideOutline: Outline<Paged<Inside> & { held: number }> = {
  name: "inside",
  first: { total: 30, held: 30 },
  measure: ({ total, held, items }) => ({
    total,
    held,
    ...looksOf(items, (row) => ({ ...byName(row), detail: long(row.detail) })),
  }),
  make: ({ total, held, ...shape }) => ({
    total,
    held,
    items: many(total, (index) => ({
      name: named(only(`${index}`, shape), index, company(index)),
      isin: `${index}`,
      symbol: null,
      detail: "Name of the industry",
      size: "Large",
      value: SOME,
      invested: SOME,
      share: RATIO,
      funds: 3,
      direct: false,
    })),
  }),
};

const owner = (index: number, look: Shape = {}): OwnerFund => ({
  scheme_code: index,
  name: named(look, index, fund(index)),
  weight: 5,
  month: today().slice(0, 7),
  yours: SOME,
});
export const ownersOutline: Outline<Owners> = {
  name: "owners",
  first: { total: 8, mine: 2 },
  measure: ({ total, mine }) => ({ total, mine: mine.length }),
  make: ({ total, mine }) => ({
    total,
    items: many(total, owner),
    mine: many(mine, owner),
    funds_checked: 100,
    credit: "Capital Friends",
    credit_url: "https://capitalfriends.in",
  }),
};

export const lotsOutline = listOf<OpenLot>("lots", 0, (index) => ({
  transaction_id: `${index}`,
  bought_on: today(),
  held_days: 400,
  units_bought: "123.456",
  units_left: "123.456",
  buy_price: "123.4567",
  value: SOME,
  gain: "2500",
  gain_per_unit: "12.34",
  share_of_gain: RATIO,
  yearly_return: 0.286,
}));

export const salesOutline = listOf<Sale>("sales", 0, (index) => ({
  transaction_id: `${index}`,
  sold_on: today(),
  units: "123.456",
  amount: SOME,
  gain: "2500",
  parts: [
    {
      bought_on: today(),
      held_days: 400,
      units: "123.456",
      buy_price: "123.4567",
      sell_price: "123.4567",
      gain: "2500",
      gain_per_unit: "12.34",
      yearly_return: 0.286,
    },
  ],
}));

export const transactionsOutline = listOf<Transaction>(
  "transactions",
  8,
  (index, look) => ({
    id: `${index}`,
    scheme_code: index,
    scheme_name: named(look, index, fund(index)),
    sip_id: null,
    txn_type: "BUY",
    txn_date: today(),
    nav_date: look.late ? FAR : today(),
    amount: "5000",
    invested: investedOf5000(look),
    nav: "123.4567",
    nav_is_custom: false,
    units: "123.456",
    account_id: look.account ? `${index}` : null,
  }),
  (row) => ({ name: long(row.scheme_name), account: flag(row.account_id), ...dutyOf(row), late: flag(row.nav_date !== row.txn_date) }),
);

export const tradesOutline = listOf<StockTransaction>(
  "trades",
  5,
  (index, look) => ({
    id: `${index}`,
    symbol: "SYMBOL.NS",
    name: named(look, index, company(index)),
    txn_type: "BUY",
    trade_date: today(),
    quantity: 10,
    price: "1234.56",
    charges: "0",
    amount: SOME,
    account_id: look.account ? `${index}` : null,
    sip_id: null,
  }),
  (row) => ({ ...byName(row), account: flag(row.account_id) }),
);

/* ---------- One fund or stock ---------- */

const PERIODS: Period[] = ["1D", "1M", "3M", "6M", "1Y", "3Y", "5Y", "10Y", "ALL"];

const shapeOfMarket = (data: MarketDetail): Shape => ({
  changes: data.changes.length,
  index: flag(data.compared_with),
  risk: flag(data.risk),
  high: flag(data.year_high),
});
function makeMarket({ changes, index, risk, high }: Shape): MarketDetail {
  const rows = PERIODS.slice(0, changes).map((period, at) => ({ period, since: today(), ratio: 0.286, yearly: at > 3 ? 0.286 : null }));
  return {
    price: "123.4567",
    price_date: today(),
    changes: rows,
    year_high: high ? "123.4567" : null,
    year_low: high ? "123.4567" : null,
    risk: risk ? { months: 36, volatility: 0.1, sharpe: 0.5, sortino: 0.5, deepest_fall: 0.1, beta: 0.5, alpha: 0.05 } : null,
    compared_with: index ? "Nifty 500" : null,
    index_changes: index ? rows : [],
  };
}
const MARKET = { changes: 9, index: 1, risk: 1, high: 1 };

const someFund = (index: number): Fund => ({
  scheme_code: index,
  scheme_name: fund(index),
  fund_house: "Name of the fund house",
  category: "Flexi Cap Fund",
  plan_is_worked_out: false,
  latest_nav: "123.4567",
  latest_nav_date: today(),
});
export const fundOutline = (scheme: string): Outline<FundDetail> => ({
  name: `fund ${scheme}`,
  first: MARKET,
  measure: (data) => ({ ...shapeOfMarket(data), name: long(data.fund.scheme_name) }),
  make: (shape) => ({
    ...makeMarket(shape),
    fund: { ...someFund(0), scheme_code: Number(scheme), scheme_name: named(shape, 0, fund(0)) },
  }),
});

export const stockOutline = (symbol: string): Outline<StockDetail> => ({
  name: `stock ${symbol}`,
  first: { ...MARKET, etf: 0, yield: 1, sector: 1, dividends: 4, splits: 0 },
  measure: (data) => ({
    ...shapeOfMarket(data),
    name: long(data.stock.name),
    etf: flag(data.stock.kind === "ETF"),
    yield: flag(data.dividend_yield !== null),
    sector: flag(data.stock.sector),
    dividends: data.dividends.length,
    splits: data.splits.length,
  }),
  make: (shape) => ({
    ...makeMarket(shape),
    stock: {
      symbol,
      name: named(shape, 0, "Name of the company"),
      exchange: "NSE",
      kind: shape.etf ? "ETF" : "STOCK",
      sector: shape.sector ? "Name of the industry" : null,
    },
    dividend_yield: shape.yield ? 0.012 : null,
    // As dates that differ, because the list tells its rows apart by them
    dividends: Array.from({ length: Math.min(shape.dividends, 60) }, (_, index) => ({ date: `${2000 + index}-01-01`, price: 12.5 })),
    splits: many(shape.splits, (index) => ({ on: `${2000 + index}-01-01`, ratio: "2" })),
  }),
});

const position = {
  units: "100",
  invested: "50000",
  average_cost: "123.4567",
  value: "50000",
  unrealised_gain: "5000",
  realised_gain: "0",
  price: "123.4567",
  price_date: today(),
};
const heldOr = <Held extends object>(name: string, held: Held): Outline<Held | null> => ({
  name,
  first: { held: 0 }, // most of those that are looked up are not
  measure: (data) => ({
    held: flag(data),
    dividends: flag(data && "dividend_total" in data && Number(data.dividend_total)),
  }),
  make: (shape) => (shape.held ? { ...held, dividend_total: shape.dividends ? "312" : "0" } : null),
});
export const fundPositionOutline = heldOr<FundHolding>("fund-position", { ...position, scheme_code: 0, scheme_name: fund(0) });
export const stockPositionOutline = heldOr<StockHolding>("stock-position", {
  ...position,
  symbol: "SYMBOL.NS",
  name: "Name of the company",
  exchange: "NSE",
  kind: "STOCK",
  dividend_total: "0",
});

const FACTS = ["size_crore", "expense_ratio", "minimum", "launched"] as const;
export const factsOutline: Outline<FundFacts> = {
  name: "fund-facts",
  first: Object.fromEntries(FACTS.map((key) => [key, 1])),
  measure: (data) => Object.fromEntries(FACTS.map((key) => [key, flag(data[key] !== null)])),
  make: (shape) => ({
    size_crore: shape.size_crore ? 10000 : null,
    size_period: "April - June 2026",
    minimum: shape.minimum ? 1000 : null,
    launched: shape.launched ? today() : null,
    expense_ratio: shape.expense_ratio ? 0.5 : null,
  }),
};

const FIGURES = ["market_cap", "price_to_earnings", "price_to_book", "return_on_equity", "debt_to_equity", "earnings_per_share"] as const;
export const fundamentalsOutline: Outline<StockFundamentals> = {
  name: "fundamentals",
  first: { ...Object.fromEntries(FIGURES.map((key) => [key, 1])), years: 4 },
  measure: (data) => ({ ...Object.fromEntries(FIGURES.map((key) => [key, flag(data[key] !== null)])), years: data.years.length }),
  make: ({ years, ...shape }) => ({
    ...(Object.fromEntries(FIGURES.map((key) => [key, shape[key] ? 12.3 : null])) as Record<(typeof FIGURES)[number], number | null>),
    years: many(years, (index) => ({ ends: `${2000 + index}-03-31`, revenue: 1e11, profit: 1e10, equity: 1e11, debt: 1e10 })),
  }),
};

export const pricesOutline: Outline<PriceHistory> = {
  name: "prices",
  first: { any: 1, change: 1, yearly: 0 },
  measure: (data) => ({ any: flag(data.points.length), change: flag(data.change !== null), yearly: flag(data.yearly !== null) }),
  make: ({ any, change, yearly }) => ({
    points: any ? [{ date: today(), price: 1 }] : [],
    change: change ? 0.286 : null,
    yearly: yearly ? 0.286 : null,
  }),
};

export const whatIfOutline: Outline<WhatIf> = {
  name: "what-if",
  first: {},
  measure: () => ({}),
  make: () => ({ invested: "180000", value: "210000", since: today(), yearly: 0.286 }),
};

export const relatedOutline = listOf<RelatedFund>(
  "related",
  3,
  (index, look) => ({
    scheme_code: index,
    scheme_name: named(look, index, fund(index)),
    latest_nav: "123.4567",
    size_crore: 10000,
    expense_ratio: 0.5,
  }),
  (row) => ({ name: long(row.scheme_name) }),
);

export const fundPortfolioOutline: Outline<FundPortfolio> = {
  name: "fund-portfolio",
  first: { assets: 3, caps: 3, industries: 12 },
  measure: (data) => ({
    assets: Object.values(data.assets).filter((weight) => weight > 0).length,
    caps: Object.values(data.market_cap).filter((weight) => weight > 0).length,
    industries: data.industries.length,
  }),
  make: ({ assets, caps, industries }) => ({
    month: today().slice(0, 7),
    assets: Object.fromEntries(many(assets, (index) => [word(index), 10])),
    market_cap: Object.fromEntries(many(caps, (index) => [word(index), 10])),
    source_url: null,
    credit: "Capital Friends",
    credit_url: "https://capitalfriends.in",
    holding_count: 50,
    top_5: 30,
    top_20: 70,
    industries: many(industries, (index) => ({ name: word(index), weight: 5 })),
  }),
};

export const fundHoldingsOutline = listOf<FundHoldingRow>(
  "fund-holdings",
  30,
  (index, look) => ({
    name: named(look, index, company(index)),
    isin: null,
    industry: "Name of the industry",
    asset: "",
    weight: 5,
    cap: "large",
  }),
  byName,
);

const fundsWith = listOf<HoldingFund>("funds-with", 10, owner, byName);
export const fundsWithOutline: Outline<Paged<HoldingFund> & { funds_checked: number; credit: string; credit_url: string }> = {
  ...fundsWith,
  make: (shape) => ({ ...fundsWith.make(shape), funds_checked: 100, credit: "Capital Friends", credit_url: "https://capitalfriends.in" }),
};

export const dividendsOutline = listOf<Dividend>("dividends", 0, (index) => ({
  on: `${2000 + index}-01-01`,
  per_share: "12.50",
  shares: "10",
  amount: "125",
}));

/* ---------- SIPs ---------- */

const sip = (index: number, look: Shape = {}): Sip => ({
  id: `${index}`,
  kind: "FUND",
  name: named(look, index, fund(index)),
  scheme_code: index,
  symbol: null,
  quantity: null,
  amount: "5000",
  warning: null,
  price_at: "CLOSE",
  price_time: null,
  entry_load: null,
  frequency: "Every month",
  interval_count: 1,
  interval_unit: "MONTH",
  repeat_on: "SAME_DAY",
  start_date: today(),
  end_date: null,
  status: "ACTIVE",
  next_date: soonOr(look.soon),
  posted_count: 5,
  scheduled_count: 12,
  skipped_count: 0,
  invested: SOME,
  units: "123.456",
  value: SOME,
  account_id: "0",
  account_name: "Bank account",
});

const lookOfSip = (data: Sip): Shape => ({ ...byName(data), soon: flag(isSoon(data.next_date)) });
export const sipsOutline: Outline<Paged<Sip> & { any_bought: boolean }> = {
  name: "sips",
  first: { total: 2, bought: 1 },
  measure: ({ total, any_bought, items }) => ({ total, bought: flag(any_bought), ...looksOf(items, lookOfSip) }),
  make: ({ total, bought, ...shape }) => ({
    total,
    any_bought: !!bought,
    items: many(total, (index) => sip(index, only(`${index}`, shape))),
  }),
};

const purchase = (index: number, look: Shape = {}): Installment => ({
  id: `${index}`,
  sequence: index,
  date: `${2025 - index}-01-01`, // apart, so that another one fits between two of them
  amount: "5000",
  invested: investedOf5000(look),
  invested_is_custom: false,
  status: "POSTED",
  transaction_id: null,
  nav: "123.4567",
  nav_is_custom: false,
  units_are_custom: false,
  nav_date: null,
  units: "123.456",
  held_units: "123.456",
  is_estimate: false,
});

export const sipOutline = (id: string): Outline<SipDetail> => ({
  name: `sip ${id}`,
  first: { bought: 5, stopped: 0, account: 1, next: 1, skipped: 0, elsewhere: 0 },
  measure: (data) => ({
    ...lookOfSip(data),
    bought: data.posted_count,
    stopped: flag(data.status === "STOPPED"),
    account: flag(data.account_id !== null),
    next: flag(data.next_purchase),
    skipped: data.skipped_before.length,
    elsewhere: flag(data.held_units !== data.units),
  }),
  make: ({ bought, stopped, account: paid, next, skipped, elsewhere, ...look }) => ({
    ...sip(0, look),
    id,
    posted_count: bought,
    invested: bought ? SOME : "0",
    status: stopped ? "STOPPED" : "ACTIVE",
    account_id: paid ? "0" : null,
    next_date: next ? soonOr(look.soon) : null,
    held_units: elsewhere ? "234.567" : "123.456",
    average_price: "123.4567",
    price: "123.4567",
    price_date: today(),
    next_purchase: next ? { ...purchase(0), status: "SCHEDULED", date: soonOr(look.soon), nav: null, units: null } : null,
    skipped_before: many(skipped, (index) => ({ ...purchase(index), status: "SKIPPED" })),
  }),
});

/** Those up to today. */
export const purchasesOutline: Outline<InstallmentPage> = (() => {
  const list = listOf("purchases", 5, purchase, dutyOf);
  return { ...list, make: (shape) => ({ ...list.make(shape), before: null, after: null, first: null, last: null }) };
})();

/* ---------- Other assets ---------- */

const kindOfAsset: AssetKind = {
  key: "",
  name: "Fixed deposit",
  short: "Fixed deposits",
  group: "",
  method: "DEPOSIT",
  about: "",
  unit: null,
  entry_kinds: [],
  labels: [],
  fields: [],
  rates: [],
  retired: false,
};

/** What the menu lists below Other assets. */
export const ownedKindsOutline: Outline<OwnedKind[]> = {
  name: "owned-kinds",
  first: { count: 0 },
  measure: (data) => ({ count: data.length, ...looksOf(data, byName) }),
  make: ({ count, ...shape }) =>
    many(count, (index) => ({ key: `${index}`, name: named(only(`${index}`, shape), index, "Fixed deposits"), count: 1 })),
};

const METHODS: AssetKind["method"][] = ["DEPOSIT", "RECURRING", "ACCOUNT", "UNITS", "VALUE"];

/** Several assets together. */
export const assetOverviewOutline: Outline<AssetOverview> = {
  name: "asset-overview",
  first: { kinds: 3, count: 3, maturities: 2, rate: 1, maturity: 1, soon: 1, closed: 0, places: 0 },
  measure: (data) => ({
    kinds: data.kinds.length,
    count: data.count,
    closed: data.closed,
    places: data.places.length,
    sales: flag(Number(data.totals.realised_gain)),
    income: flag(Number(data.totals.income)),
    rate: flag(data.average_rate),
    maturity: flag(data.maturity_value),
    soon: flag(Number(data.maturing_soon)),
    maturities: data.maturities.length,
    instalments: flag(Number(data.instalments)),
    payout: flag(data.next_payout),
    units: flag(data.units),
    limit: flag(data.yearly_limit),
    contributions: data.contributions.length,
    ...looksOf(data.kinds, byName, "kind"),
    ...looksOf(data.maturities, (row) => ({ ...byName(row), soon: flag(isSoon(row.on)) }), "due"),
  }),
  make: (shape) => ({
    totals: { ...totals, realised_gain: shape.sales ? SOME : "0", income: shape.income ? SOME : "0" },
    count: shape.count,
    closed: shape.closed,
    places: many(shape.places, (index) => `Bank ${index}`),
    kinds: many(shape.kinds, (index) => ({
      ...totals,
      key: `${index}`,
      name: named(only(`kind${index}`, shape), index, word(index)),
      count: 1,
      share: RATIO,
    })),
    year_start: today(),
    paid_this_year: SOME,
    earned_this_year: SOME,
    yearly_limit: shape.limit ? "150000" : null,
    average_rate: shape.rate ? "7.1" : null,
    maturity_value: shape.maturity ? SOME : null,
    maturing_soon: shape.soon ? SOME : "0",
    maturities: many(shape.maturities, (index) => {
      const look = only(`due${index}`, shape);
      return {
        what: "MATURITY",
        ref: `${index}`,
        name: named(look, index, "Fixed deposit"),
        detail: "Fixed deposit",
        on: soonOr(look.soon),
        amount: SOME,
        is_estimate: false,
      };
    }),
    instalments: shape.instalments ? "5000" : "0",
    next_instalment: shape.instalments ? FAR : null,
    next_payout: shape.payout ? { on: FAR, amount: "5000" } : null,
    units: shape.units ? "100" : null,
    contributions: many(shape.contributions, (index) => ({ name: word(index), amount: SOME })),
  }),
};

/** What a type is, for its own page. */
export const assetKindOutline = (key: string): Outline<AssetKind> => ({
  name: `asset-kind ${key}`,
  first: { method: 0, short: 14, about: 55, rates: 0, metal: 0 },
  measure: (data) => ({
    method: METHODS.indexOf(data.method),
    short: long(data.short),
    about: long(data.about),
    rates: data.rates.length,
    unit: long(data.unit),
    counted: flag(isCounted(data)),
  }),
  make: ({ method, short, about, rates, unit, counted }) => ({
    ...kindOfAsset,
    key,
    method: METHODS[method],
    short: words(short),
    about: words(about),
    unit: unit ? words(unit) : null,
    group: counted ? COUNTED[0] : "",
    rates: many(rates, () => ({ since: today(), rate: "7.1" }), MOST),
  }),
});

/** One asset, and what its kind asks for. */
export const assetOutline = (id: string): Outline<{ asset: Asset; kind: AssetKind }> => ({
  name: `asset ${id}`,
  first: { facts: 5, rate: 1, start: 1, maturity: 1, value: 1, closed: 0, sales: 0, income: 0 },
  measure: ({ asset, kind }) => ({
    facts: kind.fields.filter((field) => !field.opening && asset.values[field.name]).length,
    units: flag(asset.units !== null),
    price: flag(asset.price !== null),
    account: flag(asset.account_id),
    rate: flag(asset.rate !== null),
    start: flag(asset.start_date),
    maturity: flag(asset.maturity_date),
    outcome: flag(asset.maturity_value !== null),
    value: flag(asset.yearly_return !== null || Number(asset.value) > 0),
    closed: flag(asset.closed_on),
    sales: flag(Number(asset.realised_gain)),
    income: flag(Number(asset.income)),
  }),
  make: (shape) => ({
    kind: {
      ...kindOfAsset,
      fields: many(shape.facts, (index) => ({
        name: `${index}`,
        label: word(index),
        kind: "text",
        required: false,
        hint: null,
        example: null,
        options: [],
        default: null,
        opening: false,
      })),
    },
    asset: {
      ...totals,
      id,
      type: "",
      type_name: "Fixed deposit",
      group: "",
      method: shape.units ? "UNITS" : "DEPOSIT",
      unit: null,
      name: "Fixed deposit",
      institution: "Name of the bank",
      start_date: shape.start ? today() : null,
      maturity_date: shape.maturity ? FAR : null,
      closed_on: shape.closed ? today() : null,
      closed_amount: SOME,
      account_id: shape.account ? "0" : null,
      closed_account_id: null,
      moved_to_id: null,
      values: Object.fromEntries(many(shape.facts, (index) => [`${index}`, "What was entered"])),
      value: shape.value ? "250000" : "0",
      yearly_return: shape.value ? 0.286 : null,
      realised_gain: shape.sales ? SOME : "0",
      income: shape.income ? SOME : "0",
      rate: shape.rate ? "7" : null,
      maturity_value: shape.outcome ? SOME : null,
      units: shape.units ? "100" : null,
      average_cost: "123.45",
      price: shape.price ? "123.45" : null,
      price_date: today(),
      price_is_estimate: false,
    },
  }),
});

/** The assets of one type. */
export const assetRowsOutline = listOf<AssetRow>(
  "asset-rows",
  2,
  (index, look) => ({
    ...assetOutline("").make({
      facts: 0,
      units: look.units,
      price: look.price,
      rate: look.rate ?? 1,
      start: look.start ?? 1,
      maturity: look.maturity ?? 1,
      outcome: look.outcome ?? 1,
      income: look.income,
      value: 1,
    }).asset,
    id: `${index}`,
    name: named(look, index, "Fixed deposit"),
    institution: look.where ? words(look.where) : null,
    paid_this_year: SOME,
    earned_this_year: SOME,
    instalment: look.instalment ? "5000" : null,
    next_instalment: look.instalment ? FAR : null,
    next_payout: null,
    valued_on: look.valued ? today() : null,
  }),
  (row) => ({
    ...byName(row),
    where: long(row.institution),
    units: flag(row.units),
    price: flag(row.price),
    rate: flag(row.rate),
    start: flag(row.start_date),
    maturity: flag(row.maturity_date),
    outcome: flag(row.maturity_value),
    income: flag(Number(row.income)),
    instalment: flag(row.instalment),
    valued: flag(row.valued_on),
  }),
);

export const assetEntriesOutline = listOf<AssetEntry>("asset-entries", 0, (index) => ({
  id: `${index}`,
  kind: "DEPOSIT",
  entry_date: today(),
  amount: "5000",
  quantity: null,
  price: null,
  charges: "0",
  rate: null,
  label: null,
  monthly: false,
  until: null,
  account_id: null,
}));
export const assetTransactionsOutline = listOf<AssetTransaction>(
  "asset-transactions",
  4,
  (index, look) => ({
    investment_id: `${index}`,
    name: named(look, index, word(index)),
    type_name: "Fixed deposit (FD)",
    what: "OPENING",
    label: null,
    on: today(),
    amount: SOME,
    direction: "IN",
    account_id: null,
    account_name: look.account ? words(look.account) : null,
    entry_id: null,
    monthly: false,
    removes: "ENTRY",
  }),
  (row) => ({ ...byName(row), account: long(row.account_name) }),
);
export const paymentsOutline = listOf<Payment>("payments", 0, () => ({ on: today(), amount: "2500" }));
const steps = listOf<InterestStep>("interest", 0, (index) => ({
  begin: `${2000 + index}-01-01`,
  end: today(),
  days: 90,
  opening: SOME,
  added: "0",
  interest: "450",
  closing: SOME,
}));
export const interestOutline: Outline<Paged<InterestStep> & { rules: string }> = {
  ...steps,
  make: (shape) => ({ ...steps.make(shape), rules: "How the interest of each quarter is worked out" }),
};

/* ---------- Family ---------- */

export const familyOutline: Outline<FamilyState> = {
  name: "family",
  first: { members: 0, invites: 0, owner: 1, waiting: 0, email: 1 },
  measure: ({ family, invites_waiting, email_ready }) => ({
    members: family?.members.length ?? 0,
    invites: family?.invites.length ?? 0,
    owner: flag(family?.is_owner),
    waiting: invites_waiting,
    email: flag(email_ready),
  }),
  make: ({ members, invites, owner: isOwner, waiting, email }) => ({
    invites_waiting: waiting,
    email_ready: !!email,
    family: members
      ? {
          id: "",
          name: "Name of the family",
          is_owner: !!isOwner,
          members: many(members, (index) => ({
            id: `${index}`,
            name: "First Last",
            username: "username",
            role: "MEMBER",
            joined_on: today(),
            is_you: !index,
          })),
          invites: many(invites, (index) => ({
            id: `${index}`,
            who: "name@example.com",
            sent_on: today(),
            expires_on: today(),
            is_expired: false,
            is_emailed: true,
          })),
        }
      : null,
  }),
};

export const familySummaryOutline: Outline<FamilySummary> = {
  name: "family-summary",
  first: { holdings: 5, sales: 0, income: 0, members: 2, [`has ${MUTUAL_FUND}`]: 1 },
  measure: (data) => ({ ...shapeOfSummary(data), members: data.members.length }),
  make: ({ members, ...shape }) => ({
    ...makeSummary(shape),
    members: many(members, (index) => ({
      member_id: `${index}`,
      name: "First Last",
      is_you: !index,
      holding_count: 5,
      share: "0.5",
      totals,
    })),
  }),
};

export const privacyOutline: Outline<PrivacyPage> = {
  name: "family-privacy",
  first: { total: 5, held: 5, kinds: 3 },
  measure: ({ total, held, kinds, items }) => ({
    total,
    held,
    kinds: kinds.length,
    ...looksOf(kinds, byName, "kind"),
    ...looksOf(items, (row) => ({
      ...byName(row),
      category: long(row.category),
      kept: row.kept_transactions,
      whole: flag(!row.by_transaction),
      differs: row.differs.length,
    })),
  }),
  make: ({ total, held, kinds, ...shape }) => ({
    total,
    held,
    kinds: many(kinds, (index) => ({ key: `${index}`, name: named(only(`kind${index}`, shape), index, "Mutual funds") })),
    shown: SOME,
    hidden: SOME,
    left_out: SOME,
    items: many(total, (index) => {
      const look = only(`${index}`, shape);
      return {
        asset_type: MUTUAL_FUND,
        ref: `${index}`,
        name: named(look, index, fund(index)),
        category: look.category ? words(look.category) : "Flexi Cap Fund",
        issuer: "Fund",
        is_open: true,
        value: SOME,
        level: "SHOWN",
        shown: SOME,
        hidden: "0",
        left_out: "0",
        kept_transactions: look.kept ?? 0,
        by_transaction: !look.whole,
        level_for_all: "SHOWN",
        differs: many(look.differs ?? 0, (index) => ({ member_id: `${index}`, level: "HIDDEN" })),
      };
    }),
  }),
};

export const privateTransactionsOutline: Outline<Paged<PrivateTransaction> & { level: Level }> = {
  name: "family-privacy-transactions",
  first: { total: 3, shown: 1 },
  measure: ({ total, level, items }) => ({
    total,
    shown: flag(level === "SHOWN"),
    ...looksOf(items, (row) => ({ units: flag(row.units), label: long(row.label), monthly: flag(row.monthly) })),
  }),
  make: ({ total, shown, ...shape }) => ({
    total,
    level: shown ? "SHOWN" : "HIDDEN",
    items: many(total, (index) => {
      const look = only(`${index}`, shape);
      return {
        id: `${index}`,
        what: "BUY",
        on: today(),
        amount: SOME,
        units: look.units === 0 ? null : "12.345",
        label: look.label ? words(look.label) : null,
        is_sip: false,
        monthly: !!look.monthly,
        level: "SHOWN",
        level_for_all: "SHOWN",
        differs: [],
      };
    }),
  }),
};

export const inviteOutline: Outline<InviteView> = {
  name: "invite",
  first: {},
  measure: () => ({}),
  make: () => ({
    id: "",
    family_name: "the family",
    invited_by: "First Last",
    members: ["First Last", "First Last"],
    expires_on: today(),
    leaves_first: null,
  }),
};

/* ---------- Search ---------- */

/** What was found for the words, of one kind. Only funds have a NAV. */
export const foundOutline = (title: string, query: string, first: number, hasNav: boolean) =>
  of(
    listOf<Found & { nav?: string }>("found", first, (index) => ({
      to: `${index}`,
      title: fund(index),
      sub: "Flexi Cap Fund",
      logo: { name: "Fund" },
      nav: hasNav ? "123.4567 on 1 Jan 2026" : undefined,
    })),
    title,
    query,
  );
