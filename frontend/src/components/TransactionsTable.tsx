import { useState } from "react";
import { Link } from "react-router-dom";
import { type Transaction, transactionsApi } from "../api/transactions";
import { longDate, price, rupeesExact, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { Table } from "./Table";
import { TransactionForm } from "./TransactionForm";
import { Button, ErrorNote } from "./ui";

export function TransactionsTable({ items, showFund = true }: { items: Transaction[]; showFund?: boolean }) {
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const remove = useSave(transactionsApi.remove, () => setConfirming(null));
  return (
    <>
      <ErrorNote error={remove.error} />
      <Table
        size={showFund ? "medium" : "small"}
        rows={items}
        rowKey={(item) => item.id}
        columns={[
          showFund && {
            label: "Fund",
            cell: (item) => <Link to={`/funds/${item.scheme_code}`}>{item.scheme_name}</Link>,
            bare: true,
          },
          {
            label: "Date",
            cell: (item) => (
              <>
                {longDate(item.txn_date)}
                {item.nav_date !== item.txn_date && <span className="sub">NAV of {longDate(item.nav_date)}</span>}
              </>
            ),
          },
          {
            label: "Type",
            cell: (item) => (
              <span className={`chip ${item.txn_type === "BUY" ? "chip-good" : "chip-bad"}`}>
                {item.txn_type === "SELL" ? "Sold" : item.sip_id ? "SIP purchase" : "Bought"}
              </span>
            ),
          },
          { label: "Amount", cell: (item) => rupeesExact(item.amount), kind: "number" },
          { label: "NAV", cell: (item) => price(item.nav), kind: "code" },
          { label: "Units", cell: (item) => units(item.units), kind: "code" },
          {
            label: "Actions",
            kind: "actions",
            cell: (item) =>
              confirming === item.id ? (
                <>
                  <Button kind="danger" onClick={() => remove.mutate(item.id)} disabled={remove.isPending}>
                    Delete
                  </Button>
                  <Button kind="quiet" onClick={() => setConfirming(null)}>
                    Keep
                  </Button>
                </>
              ) : (
                <>
                  <Button kind="quiet" onClick={() => setEditing(item)}>
                    Edit
                  </Button>
                  <Button kind="quiet" onClick={() => setConfirming(item.id)}>
                    Delete
                  </Button>
                </>
              ),
          },
        ]}
      />
      {editing && <TransactionForm existing={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
