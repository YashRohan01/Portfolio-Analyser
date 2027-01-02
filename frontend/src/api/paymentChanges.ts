import { type Id, request } from "./client";
import type { IntervalUnit, NewSchedule, Sip } from "./sips";

export type PaymentStatus = "ACTIVE" | "PAUSED" | "STOPPED";

/** A recurring payment as it is, or as it will be. */
export type Terms = {
  amount: string | null;
  /** Then the amount is only an estimate. */
  quantity: string | null;
  frequency: string;
  next_date: string | null;
  end_date: string | null;
  account_name: string | null;
  status: PaymentStatus;
};

/** What becomes different. Fields that are left out stay as they are. */
export type PaymentChange = {
  sip_id?: Id | null;
  recurring_id?: Id | null;
  loan_id?: Id | null;
  amount?: string | null;
  quantity?: string | null;
  schedule?: NewSchedule | null;
  end_date?: string | null;
  /** Takes the end away. An empty end_date leaves it as it is. */
  no_end?: boolean;
  account_id?: Id | null;
  status?: PaymentStatus | null;
  skip?: string | null;
};

type Rhythm = { interval_count: number; interval_unit: IntervalUnit };

/** One that was worked out from a message in the chat. */
export type ChangedPayment = {
  kind: "SIP" | "PAYMENT" | "EMI";
  ref: Id;
  name: string;
  sip_kind: Sip["kind"] | null;
  issuer: string | null;
  before: Terms & Rhythm;
  after: Terms & Rhythm;
  change: PaymentChange;
  /** False when it isn't clear that this one was meant. */
  is_sure: boolean;
};

/** All of them are changed, or none. */
export const changePayments = (changes: PaymentChange[], voice_request_id?: Id) =>
  request<void>("/recurring/changes", { method: "POST", body: { changes, voice_request_id } });
