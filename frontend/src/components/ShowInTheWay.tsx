import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { InTheWay } from "../api/client";

/** The transactions page with only that day listed, and this one framed. */
export const transactionLink = ({ id, kind, on }: InTheWay) => `/transactions?${new URLSearchParams({ kind, on, show: id })}`;

/** Leads from "this can't be deleted" to the transaction that has to go first, with only that day listed. */
export function ShowInTheWay({ transaction }: { transaction: InTheWay }) {
  return (
    <Link className="button button-plain" to={transactionLink(transaction)}>
      {transaction.kind === "other_assets" ? "Show that transaction" : "Show that sale"}
      <ArrowRight size={16} aria-hidden />
    </Link>
  );
}
