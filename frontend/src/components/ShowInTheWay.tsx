import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";
import type { InTheWay } from "../api/client";

/** Leads from "this can't be deleted" to the transaction that has to go first, with only that day listed. */
export function ShowInTheWay({ transaction: { id, kind, on } }: { transaction: InTheWay }) {
  return (
    <Link className="button button-plain" to={`/transactions?${new URLSearchParams({ kind, on, show: id })}`}>
      {kind === "other_assets" ? "Show that transaction" : "Show that sale"}
      <ArrowRight size={16} aria-hidden />
    </Link>
  );
}
