import { ExternalLink } from "lucide-react";
import { useNavigate } from "react-router-dom";
import type { StatementLine } from "../api/accounts";
import type { InTheWay } from "../api/client";
import { stocksApi } from "../api/stocks";
import { transactionsApi } from "../api/transactions";
import { holdingLink } from "../lib/assets";
import { longDate } from "../lib/format";
import { useSave } from "../lib/useSave";
import { useEntryActions } from "./MoneyTable";
import { RowActions } from "./RowActions";
import { transactionLink } from "./ShowInTheWay";
import { ErrorNote } from "./ui";

/** Editing and deleting what is behind a line of an account's statement: a payment, or a purchase or sale. */
export function useStatementActions() {
  const navigate = useNavigate();
  const entries = useEntryActions();
  const remove = useSave(
    ({ kind, id }: InTheWay) => (kind === "funds" ? transactionsApi.remove(id) : stocksApi.remove(id)),
    undefined,
    "Transaction deleted",
  );
  return {
    actions: ({ entry, trade, label, on, source, ref }: StatementLine) => {
      if (entry) return entries.actions(entry);
      const of = `${label}, ${longDate(on)}`;
      if (trade) {
        return (
          <RowActions
            of={of}
            editLabel="Edit in Transactions"
            onEdit={() => navigate(transactionLink(trade))}
            onDelete={() => remove.mutate(trade)}
            busy={remove.isPending}
          />
        );
      }
      // A dividend or interest is worked out, so it only changes with the investment it comes from
      const home = holdingLink(source, ref);
      return home && <RowActions of={of} more={[{ label: "Open investment", icon: ExternalLink, onSelect: () => navigate(home) }]} />;
    },
    form: (
      <>
        {entries.form}
        <ErrorNote reveal error={remove.error} />
      </>
    ),
  };
}
