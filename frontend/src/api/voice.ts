import { request } from "./client";
import type { EntryKind } from "./entries";

export type VoiceField = "kind" | "amount" | "account_id" | "to_account_id" | "entry_date" | "payee";

/** The form, filled in from what was said. Nothing is saved yet. */
export type VoiceDraft = {
  request_id: number;
  transcript: string;
  /** The button that was pressed. */
  kind: EntryKind;
  /** Only when the words disagree with the button. */
  kind_said: EntryKind | null;
  amount: string | null;
  account_id: number | null;
  to_account_id: number | null;
  entry_date: string;
  payee: string | null;
  note: string | null;
  /** What to look at before saving. */
  highlights: { field: VoiceField; text: string }[];
};

export const voiceApi = {
  settings: () => request<{ enabled: boolean; max_seconds: number; sent_to: string[] }>("/voice"),
  fill: (audio: Blob, kind: EntryKind, account_id?: number) => {
    const body = new FormData();
    body.append("file", audio, "speech.wav");
    body.append("kind", kind);
    if (account_id !== undefined) body.append("account_id", String(account_id));
    return request<VoiceDraft>("/voice/transactions", { method: "POST", body });
  },
};
