import { AccountLine } from "./AccountCards";
import { WithLogo } from "./Logo";
import { CalendarSync, ChartLine } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Id } from "../api/client";
import { type Transaction, transactionsApi } from "../api/transactions";
import { longDate, price, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { PaidAmount } from "./PaidAmount";
import { RowActions } from "./RowActions";
import { Table } from "./Table";
import { TransactionForm } from "./TransactionForm";
import { ErrorNote } from "./ui";

export function TransactionsTable({ items, showFund = true, marked }: { items: Transaction[]; showFund?: boolean; marked?: Id }) {
  const [editing, setEditing] = useState<Transaction | null>(null);
  const navigate = useNavigate();
  const remove = useSave(transactionsApi.remove, undefined, "Transaction deleted");
  return (
    <>
      <ErrorNote reveal error={remove.error} />
      <Table
        size={showFund ? "medium" : "small"}
        rows={items}
        marked={marked}
        rowKey={(item) => item.id}
        columns={[
          showFund && {
            label: "Fund",
            cell: (item) => (
              <WithLogo name={item.scheme_name ?? "Fund"}>
                <Link to={`/funds/${item.scheme_code}`}>{item.scheme_name}</Link>
              </WithLogo>
            ),
            bare: true,
          },
          {
            label: "Date",
            brief: showFund ? "under" : undefined,
            bare: !showFund,
            cell: (item) => (
              <>
                {longDate(item.txn_date)}
                {item.nav_date !== item.txn_date && <span className="sub">NAV of {longDate(item.nav_date)}</span>}
              </>
            ),
          },
          {
            label: "Type",
            brief: showFund ? undefined : "under",
            cell: (item) => (
              <>
                <span className={`chip ${item.txn_type === "BUY" ? "chip-good" : "chip-bad"}`}>
                  {item.txn_type === "SELL" ? "Sold" : item.sip_id ? "SIP purchase" : "Bought"}
                </span>
                {showFund && <AccountLine id={item.account_id} />}
              </>
            ),
          },
          { label: "Amount", brief: "value", cell: (item) => <PaidAmount {...item} />, kind: "number" },
          {
            label: "NAV",
            cell: (item) => (
              <>
                {price(item.nav)}
                {item.nav_is_custom && <span className="sub">Your price</span>}
              </>
            ),
            kind: "code",
          },
          { label: "Units", cell: (item) => units(item.units), kind: "code" },
          {
            label: "Actions",
            kind: "actions",
            cell: (item) => (
              <RowActions
                of={`the ${item.txn_type === "BUY" ? "purchase" : "sale"} of ${longDate(item.txn_date)}`}
                onEdit={() => setEditing(item)}
                onDelete={() => remove.mutate(item.id)}
                busy={remove.isPending}
                more={[
                  showFund && { label: "Open fund", icon: ChartLine, onSelect: () => navigate(`/funds/${item.scheme_code}`) },
                  item.sip_id !== null && { label: "Open SIP", icon: CalendarSync, onSelect: () => navigate(`/sips/${item.sip_id}`) },
                ]}
              />
            ),
          },
        ]}
      />
      {editing && <TransactionForm existing={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
