import { type Id, type Paged, type PageFilter, request, toQuery } from "./client";
import type { AllocationGroup, Holding, HoldingFilter, Slice, Summary, Timeline, TimelineFilter, Totals } from "./portfolio";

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
