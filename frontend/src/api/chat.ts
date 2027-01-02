import type { Entry } from "./entries";
import type { FormStart } from "./formStart";
import { type Id, request } from "./client";
import type { ChangedPayment } from "./paymentChanges";
import type { InvestmentDraft, VoiceDraft } from "./voice";

/** What a message can be about. The server knows a few more, which it answers with a page to open. */
export type Thing = "SIP" | "PAYMENT" | "TRANSACTION" | "ASSET" | "ACCOUNT" | "LOAN" | "GOAL";

/** One of the user's own things that fits what was said. */
export type FoundThing = { thing: Thing; ref: Id; name: string; detail: string | null; entry: Entry | null };

export type Step = "ADD_CATEGORY" | "RENAME_CATEGORY" | "ADD_RULE" | "SET_BALANCE" | "SET_OWED" | "CLOSE_ACCOUNT" | "FINISH_GOAL";

/** What the user gets to check. Nothing of it is saved yet. */
export type Part =
  | { type: "PAYMENTS"; changes: ChangedPayment[]; notes: string[]; /** What was to stay as it is. */ left_out?: string[] }
  | { type: "MONEY"; draft: VoiceDraft }
  /** Told together, and saved one by one. */
  | { type: "TRANSACTIONS"; drafts: VoiceDraft[] }
  | { type: "INVESTMENT"; draft: InvestmentDraft }
  | { type: "FORM"; thing: Thing; found: FoundThing[]; values: FormStart }
  | { type: "DELETE"; found: FoundThing[]; total: number; is_sure: boolean }
  | { type: "STEP"; step: Step; title: string; before: string | null; after: string | null; ref: Id | null; values: FormStart }
  | { type: "OPEN"; text: string; label: string; to: string }
  | { type: "TEXT"; text: string };

export type PartOf<Type extends Part["type"]> = Extract<Part, { type: Type }>;

export type ChatAnswer = { request_id: Id; transcript: string; parts: Part[] };

/** What the page that is open is about: "this SIP", or the account of a transaction that names none. */
export type OpenPage = { sip_id?: Id; account_id?: Id; about?: "MONEY" | "INVESTMENT" };

export const chatApi = {
  /** `earlier` is what was said just before, so that "make it 700" is understood. */
  write: (text: string, earlier: string[], { sip_id, account_id }: OpenPage) =>
    request<ChatAnswer>("/chat", { method: "POST", body: { text, earlier, sip_id, account_id } }),
  speak: (audio: Blob, earlier: string[], page: OpenPage) => {
    const body = new FormData();
    body.append("file", audio, "speech.wav");
    for (const text of earlier) body.append("earlier", text);
    for (const [name, value] of Object.entries(page)) if (value) body.append(name, value);
    return request<ChatAnswer>("/chat/spoken", { method: "POST", body });
  },
};
