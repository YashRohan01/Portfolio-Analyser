import { type Id, request } from "./client";
import type { EntryKind } from "./entries";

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

export const voiceApi = {
  settings: () => request<{ enabled: boolean; max_seconds: number; sent_to: string[] }>("/voice"),
  fill: (audio: Blob, account_id?: Id) => {
    const body = new FormData();
    body.append("file", audio, "speech.wav");
    if (account_id !== undefined) body.append("account_id", account_id);
    return request<VoiceDraft>("/voice/transactions", { method: "POST", body });
  },
};
