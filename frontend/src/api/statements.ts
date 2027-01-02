import type { EntryKind } from "./entries";
import { type Id, type Paged, type PageFilter, request, requestFile, toQuery } from "./client";

/** What still needs an answer, what is sorted, what Kosh has already, what came with another statement, and what the user leaves out. */
export type Part = "ASK" | "SORTED" | "KNOWN" | "IMPORTED" | "LEFT_OUT";

export type StatementImport = {
  id: Id;
  account_id: Id;
  account_name: string;
  file_name: string;
  status: "REVIEW" | "SAVED";
  since: string;
  until: string;
  created_at: string;
  lines: number;
  /** Lines that could not be read. */
  unread: number;
  /** Places where the balance the bank prints does not follow. */
  breaks: number;
  has_balance: boolean;
  closing_balance: string | null;
  /** Whether the last digits of the account are in the file. Empty when that isn't known. */
  names_account: boolean | null;
  money_in: string;
  money_out: string;
  /** Payees without an answer. */
  asks: number;
  counts: Record<Part, number>;
  /** Lines that are in Kosh already, also those that are added anyway. Not those of another statement. */
  duplicates: number;
  can_start_here: boolean;
  starts_here: boolean;
  /** Null when the user gave no starting amount. */
  account_starts: string | null;
  /** What Kosh has on the last day, once it is saved. */
  off_by: string | null; // how far the payments of a card are from its total due
};

/** What a file says about itself, and the account it seems to be for. */
export type StatementLook = {
  bank: string | null;
  is_card: boolean;
  last4: string | null;
  since: string;
  until: string;
  lines: number;
  account_id: Id | null;
  /** Its number is on the file, it is the only one at this bank, or the only one it can be. */
  match: "NUMBER" | "BANK" | "ONLY" | null;
  /** How many accounts fit equally well. */
  possible: number;
};

type Answer = {
  kind: EntryKind;
  payee: string | null;
  category_id: Id | null;
  category_name: string | null;
  subcategory_name: string | null;
  other_account_id: Id | null;
  note: string | null;
  same_as: string | null;
};

/** Lines with the same payee, all in or all out. */
export type StatementGroup = Answer & {
  key: string;
  is_in: boolean;
  count: number;
  total: string;
  since: string;
  until: string;
  is_mixed: boolean;
  /** Its lines have different notes, so `note` is empty. */
  notes_differ: boolean;
  reason: string;
  /** One of them as the bank wrote it. */
  sample: string;
};

export type BankLine = Answer & { id: Id; line_date: string; description: string; amount: string; is_left_out: boolean };

/** A line in its place in the statement. */
export type PrintedLine = BankLine & {
  part: Part;
  /** After this line, as the bank has it. Empty when the file has none, or when lines are missing. */
  balance: string | null;
  /** Everything that is sorted together with it. */
  group: StatementGroup;
};

export type LineChoice = {
  part: Part;
  key: string;
  is_in: boolean;
  /** Left out for the whole group. */
  line_ids?: Id[];
  kind?: EntryKind;
  category_id?: Id | null;
  other_account_id?: Id | null;
  is_left_out?: boolean;
  /** Left out to keep what is there. An empty text takes it away. */
  note?: string;
  remember?: boolean;
};

/** Of transactions with the same date and amount: only those in Kosh, as many as the statement has, or every one. */
export type Keep = "RECORDED" | "STATEMENT" | "ALL";

/** One day and amount that is in Kosh already and in the statement again. */
export type Duplicate = {
  line_date: string;
  amount: string;
  recorded: string[];
  lines: { id: Id; payee: string | null; description: string }[];
  /** Empty when the lines were chosen one by one. */
  keep: Keep | null;
};

export type DuplicateAnswers = {
  /** For all that aren't among the choices. */
  everything: Keep | null;
  choices: { line_date: string; amount: string; keep: Keep }[];
};

/** The answer of the server when a file is locked. */
export const LOCKED = 423;

const at = (id: Id) => `/statements/${id}`;

type Given = { file: File; password: string };

const formOf = ({ file, password }: Given) => {
  const body = new FormData();
  body.set("file", file);
  if (password) body.set("password", password);
  return body;
};

export const statementsApi = {
  /** Finds the account a file is for. Nothing is kept. */
  look: (given: Given) => request<StatementLook>("/statements/look", { method: "POST", body: formOf(given) }),
  read: ({ account_id, ...given }: Given & { account_id: Id }) => {
    const body = formOf(given);
    body.set("account_id", account_id);
    return request<StatementImport>("/statements", { method: "POST", body });
  },
  list: (filter: PageFilter & { account_id?: Id }) => request<Paged<StatementImport>>(`/statements${toQuery(filter)}`),
  get: (id: Id) => request<StatementImport>(at(id)),
  groups: (id: Id, filter: PageFilter & { part: Part }) =>
    request<Paged<StatementGroup>>(`${at(id)}/groups${toQuery(filter)}`),
  all: (id: Id, filter: PageFilter) => request<Paged<PrintedLine>>(`${at(id)}/all${toQuery(filter)}`),
  lines: (id: Id, filter: PageFilter & { part: Part; key: string; is_in: boolean }) =>
    request<Paged<BankLine>>(`${at(id)}/lines${toQuery(filter)}`),
  choose: (id: Id, choice: LineChoice) => request<{ changed: number }>(`${at(id)}/lines`, { method: "PATCH", body: choice }),
  duplicates: (id: Id, filter: PageFilter) => request<Paged<Duplicate>>(`${at(id)}/duplicates${toQuery(filter)}`),
  chooseDuplicates: (id: Id, answers: DuplicateAnswers) =>
    request<{ left_out: number }>(`${at(id)}/duplicates`, { method: "PATCH", body: answers }),
  save: (id: Id, start_here: boolean) => request<StatementImport>(`${at(id)}/save`, { method: "POST", body: { start_here } }),
  remove: (id: Id) => request<void>(at(id), { method: "DELETE" }),
  download: (account_id: Id, period: { since?: string; until?: string }) =>
    requestFile(`/accounts/${account_id}/statement/file${toQuery(period)}`),
};
