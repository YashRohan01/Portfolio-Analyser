import { type Id, type Paged, type PageFilter, request, toQuery } from "./client";
import type { AllocationGroup, AssetType, Holding, HoldingFilter, Slice, Summary, Timeline, TimelineFilter, Totals } from "./portfolio";

export type Member = { id: Id; name: string; username: string | null; role: "OWNER" | "MEMBER"; joined_on: string; is_you: boolean };

/** Sent, and not answered yet. */
export type Invite = { id: Id; who: string; sent_on: string; expires_on: string; is_expired: boolean; is_emailed: boolean };

export type Family = { id: Id; name: string; is_owner: boolean; members: Member[]; invites: Invite[] };

export type FamilyState = {
  family: Family | null;
  /** Invites for this user. Who sent them is only said to somebody who opens the link in the email. */
  invites_waiting: number;
  /** False while the server has no email settings. */
  email_ready: boolean;
};

export type Person = { name: string; who: string };

export type InviteView = {
  id: Id;
  family_name: string;
  invited_by: string;
  members: string[];
  expires_on: string;
  /** The family they have to leave before they can join this one. */
  leaves_first: string | null;
};

export type MemberTotals = {
  member_id: Id;
  name: string;
  is_you: boolean;
  holding_count: number;
  share: string | null;
  totals: Totals;
};
export type FamilySummary = Summary & { members: MemberTotals[] };

export type Holder = { member_id: Id; name: string; units: string | null; invested: string; value: string };
/** A fund or stock that several members hold is one holding. Other assets have no `ref`, because only their owner can open them. */
type FamilyHolding = Omit<Holding, "ref" | "trend"> & { ref: string | null; holders: Holder[] };

type Of = { member: Id[] };

export const familyApi = {
  get: () => request<FamilyState>("/family"),
  start: (name: string) => request<FamilyState>("/family", { method: "POST", body: { name } }),
  rename: (name: string) => request<FamilyState>("/family", { method: "PATCH", body: { name } }),
  removeMember: (id: Id) => request<void>(`/family/members/${id}`, { method: "DELETE" }),

  find: (who: string) => request<Person>("/family/people/search", { method: "POST", body: { who } }),
  invite: (who: string) => request<Invite>("/family/invites", { method: "POST", body: { who } }),
  sendAgain: (id: Id) => request<Invite>(`/family/invites/${id}/send`, { method: "POST" }),
  cancelInvite: (id: Id) => request<void>(`/family/invites/${id}`, { method: "DELETE" }),
  viewInvite: (token: string) => request<InviteView>("/family/invites/view", { method: "POST", body: { token } }),
  accept: (token: string) => request<void>("/family/invites/accept", { method: "POST", body: { token } }),
  decline: (token: string) => request<void>("/family/invites/decline", { method: "POST", body: { token } }),

  summary: (of: Of) => request<FamilySummary>(`/family/summary${toQuery(of)}`),
  holdings: async (filter: HoldingFilter & Of & PageFilter) => {
    const page = await request<Paged<FamilyHolding> & { held: number; categories: string[] }>(`/family/holdings${toQuery(filter)}`);
    const items: Holding[] = page.items.map((item, index) => ({
      ...item,
      ref: item.ref ?? "",
      key: `${item.asset_type}:${item.ref ?? `row ${(filter.offset ?? 0) + index}`}`,
      trend: [],
    }));
    return { ...page, items };
  },
  allocation: (of: Of) => request<Record<AllocationGroup, Slice[]>>(`/family/allocation${toQuery(of)}`),
  timeline: (filter: TimelineFilter & Of) => request<Timeline>(`/family/timeline${toQuery(filter)}`),
};

/** What the family sees of something: all of it, only its amount without a name, or nothing at all. */
export type Level = "SHOWN" | "HIDDEN" | "LEFT_OUT";

/** Somebody for whom it differs from what everybody sees. */
export type MemberLevel = { member_id: Id; level: Level };

/** One of the user's own investments. The three amounts are how its value is divided by the levels of its transactions. */
export type PrivateHolding = {
  asset_type: AssetType;
  ref: string;
  name: string;
  category: string | null;
  issuer: string | null;
  is_open: boolean;
  value: string;
  level: Level;
  shown: string;
  hidden: string;
  left_out: string;
  /** Transactions with a choice of their own. */
  kept_transactions: number;
  /** False for a deposit, which is a single thing. */
  by_transaction: boolean;
  /** What everybody without a choice of their own sees. */
  level_for_all: Level;
  /** Also with the same level, when only transactions differ. */
  differs: MemberLevel[];
};
export type PrivacyPage = Paged<PrivateHolding> & {
  /** Every kind the user has something of: MUTUAL_FUND, STOCK, or a type of other asset. */
  kinds: { key: string; name: string }[];
  /** Of the chosen kind. The three amounts are of everything. */
  held: number;
  shown: string;
  hidden: string;
  left_out: string;
};
/** Without a member it is about everybody who has no choice of their own. */
export type PrivacyFilter = { q: string; level: Level | ""; kind: string; member: Id };
export const ALL_PRIVACY: PrivacyFilter = { q: "", level: "", kind: "", member: "" };

export type PrivateTransaction = {
  id: Id;
  what: "BUY" | "SELL" | "DEPOSIT" | "WITHDRAW" | "INCOME";
  on: string;
  amount: string;
  units: string | null;
  label: string | null;
  is_sip: boolean;
  /** Repeats every month, and all of it has one level. */
  monthly: boolean;
  level: Level;
  level_for_all: Level;
  differs: MemberLevel[];
};

type OfHolding = Pick<PrivateHolding, "asset_type" | "ref">;

const HOLDINGS: Record<AssetType, string> = { MUTUAL_FUND: "scheme_codes", STOCK: "symbols", INVESTMENT: "investment_ids" };
const TRANSACTIONS: Record<AssetType, string> = { MUTUAL_FUND: "transaction_ids", STOCK: "stock_transaction_ids", INVESTMENT: "entry_ids" };

const onlyFor = (member: Id) => (member ? { member_id: member } : {});
const choose = (body: Record<string, unknown>) => request<void>("/family/privacy", { method: "PUT", body });

export const privacyApi = {
  holdings: (filter: PrivacyFilter & PageFilter) => request<PrivacyPage>(`/family/privacy${toQuery(filter)}`),
  transactions: (filter: OfHolding & { member: Id } & PageFilter) =>
    request<Paged<PrivateTransaction> & { level: Level }>(`/family/privacy/transactions${toQuery(filter)}`),
  setHoldings: (items: OfHolding[], level: Level, member: Id) => {
    const body: Record<string, unknown> = { level, ...onlyFor(member) };
    for (const [type, name] of Object.entries(HOLDINGS)) {
      const refs = items.filter((item) => item.asset_type === type).map((item) => item.ref);
      if (refs.length) body[name] = type === "MUTUAL_FUND" ? refs.map(Number) : refs;
    }
    return choose(body);
  },
  setTransactions: (type: AssetType, ids: Id[], level: Level, member: Id) =>
    choose({ level, ...onlyFor(member), [TRANSACTIONS[type]]: ids }),
};
