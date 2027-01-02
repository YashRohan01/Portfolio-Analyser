import { type Id, request } from "./client";
import type { EntryKind } from "./entries";
import type { Fund } from "./funds";
import type { IntervalUnit, RepeatOn } from "./sips";
import type { Stock } from "./stocks";

export type VoiceField = "amount" | "account_id" | "to_account_id" | "entry_date" | "payee";

/** The form, filled in from what was said. Nothing is saved yet. */
export type VoiceDraft = {
  request_id: Id;
  transcript: string;
  /** What the words say it was. */
  kind: EntryKind;
  amount: string | null;
  account_id: Id | null;
  to_account_id: Id | null;
  entry_date: string;
  payee: string | null;
  note: string | null;
  /** What to look at before saving. */
  highlights: { field: VoiceField; text: string }[];
};

/** Planned purchases that went another way. */
export type SpokenChange = {
  from_date: string;
  to_date: string;
  skipped: boolean;
  amount: string | null;
  /** Of the usual amount. */
  times: string | null;
  moved_to: string | null;
};

export type SpokenTrade = { kind: "BUY" | "SELL"; date: string; amount: string | null; units: string | null; everything: boolean };

/** A SIP with all that went differently, or purchases and sales. Nothing is saved yet. */
export type InvestmentDraft = {
  request_id: Id;
  transcript: string;
  kind: "FUND" | "STOCK";
  name: string | null;
  fund: (Pick<Fund, "scheme_code"> & { scheme_name: string | null } & Partial<Fund>) | null;
  stock: Pick<Stock, "symbol" | "name"> | null;
  sip: {
    amount: string | null;
    quantity: string | null;
    interval_count: number;
    interval_unit: IntervalUnit;
    repeat_on: RepeatOn;
    start_date: string | null;
    end_date: string | null;
    installment_count: number | null;
  } | null;
  changes: SpokenChange[];
  trades: SpokenTrade[];
  account_id: Id | null;
  /** What to look at before saving. */
  notes: { field: string; text: string }[];
};

export type VoiceSettings = {
  enabled: boolean;
  max_seconds: number;
  /** A SIP takes longer to tell. */
  investment_seconds: number;
  /** The companies that may get the recording. */
  sent_to: string[];
};

export const voiceApi = {
  settings: () => request<VoiceSettings>("/voice"),
  tell: (audio: Blob) => {
    const body = new FormData();
    body.append("file", audio, "speech.wav");
    return request<InvestmentDraft>("/voice/investments", { method: "POST", body });
  },
  fill: (audio: Blob, account_id?: Id) => {
    const body = new FormData();
    body.append("file", audio, "speech.wav");
    if (account_id !== undefined) body.append("account_id", account_id);
    return request<VoiceDraft>("/voice/transactions", { method: "POST", body });
  },
};
