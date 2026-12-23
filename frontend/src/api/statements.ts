import type { EntryKind } from "./entries";
import { type Paged, type PageFilter, request, requestFile, toQuery } from "./client";

/** What still needs an answer, what is sorted, what Kosha has already, and what the user leaves out. */
export type Part = "ASK" | "SORTED" | "KNOWN" | "LEFT_OUT";

export type StatementImport = {
  id: number;
  account_id: number;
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
  can_start_here: boolean;
  starts_here: boolean;
  account_starts: string;
  /** What Kosha has on the last day, once it is saved. */
  kosha_balance: string | null;
};

type Answer = {
  kind: EntryKind;
  payee: string | null;
  category_id: number | null;
  category_name: string | null;
  subcategory_name: string | null;
  other_account_id: number | null;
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

export type BankLine = Answer & { id: number; line_date: string; description: string; amount: string; is_left_out: boolean };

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
  line_ids?: number[];
  kind?: EntryKind;
  category_id?: number | null;
  other_account_id?: number | null;
  is_left_out?: boolean;
  /** Left out to keep what is there. An empty text takes it away. */
  note?: string;
  remember?: boolean;
};

/** The answer of the server when a file is locked. */
export const LOCKED = 423;

const at = (id: number) => `/statements/${id}`;

export const statementsApi = {
  read: ({ account_id, file, password }: { account_id: number; file: File; password: string }) => {
    const body = new FormData();
    body.set("account_id", String(account_id));
    body.set("file", file);
    if (password) body.set("password", password);
    return request<StatementImport>("/statements", { method: "POST", body });
  },
  list: (filter: PageFilter & { account_id?: number }) => request<Paged<StatementImport>>(`/statements${toQuery(filter)}`),
  get: (id: number) => request<StatementImport>(at(id)),
  groups: (id: number, filter: PageFilter & { part: Part }) =>
    request<Paged<StatementGroup>>(`${at(id)}/groups${toQuery(filter)}`),
  all: (id: number, filter: PageFilter) => request<Paged<PrintedLine>>(`${at(id)}/all${toQuery(filter)}`),
  lines: (id: number, filter: PageFilter & { part: Part; key: string; is_in: boolean }) =>
    request<Paged<BankLine>>(`${at(id)}/lines${toQuery(filter)}`),
  choose: (id: number, choice: LineChoice) => request<{ changed: number }>(`${at(id)}/lines`, { method: "PATCH", body: choice }),
  save: (id: number, start_here: boolean) => request<StatementImport>(`${at(id)}/save`, { method: "POST", body: { start_here } }),
  remove: (id: number) => request<void>(at(id), { method: "DELETE" }),
  download: (account_id: number, period: { since?: string; until?: string }) =>
    requestFile(`/accounts/${account_id}/statement/file${toQuery(period)}`),
};
