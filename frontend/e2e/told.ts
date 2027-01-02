import type { Part } from "../src/api/chat";
import type { VoiceDraft } from "../src/api/voice";

/** What the server makes of a message, with made-up payments. */

export const terms = (amount: string | null, more = {}) => ({
  amount,
  quantity: null,
  frequency: "Every month",
  interval_count: 1,
  interval_unit: "MONTH" as const,
  next_date: "2027-01-05",
  end_date: null,
  account_name: "HDFC Salary",
  status: "ACTIVE" as const,
  ...more,
});
export const sip = (name: string, from: string, to: string) => ({
  kind: "SIP" as const,
  ref: name,
  name,
  sip_kind: "FUND" as const,
  issuer: null,
  before: terms(from),
  after: terms(to),
  change: { sip_id: name, amount: to },
  is_sure: true,
});
export const RAISED: Part[] = [
  {
    type: "PAYMENTS",
    changes: [
      sip("Parag Parikh Flexi Cap Fund - Direct Plan - Growth", "5000.00", "5500.00"),
      sip("Axis ELSS- Tax Saver Fund - Direct Plan - Growth Option", "5000.00", "5500.00"),
      sip("Nippon India Small Cap Fund - Direct Plan Growth Plan - Growth Option", "125000.00", "125500.00"),
    ],
    notes: [],
    left_out: ["Quant Small Cap Fund - Direct Plan - Growth"],
  },
];
export const paid = (payee: string, amount: string, highlights: VoiceDraft["highlights"] = []): VoiceDraft => ({
  request_id: "r",
  transcript: `${amount} to ${payee}`,
  kind: "EXPENSE",
  amount,
  account_id: "plNbX0ZbRIeKhiA3B7luBQ",
  to_account_id: null,
  entry_date: "2026-12-22",
  payee,
  note: null,
  highlights,
});
export const PAID: Part[] = [
  {
    type: "TRANSACTIONS",
    drafts: [
      paid("Swiggy", "450.00"),
      paid("Uber", "200.00", [{ field: "account_id", text: "No account was named for this one, so it is the one before." }]),
      paid("Phoenix Marketcity parking", "125099.00"),
    ],
  },
];
