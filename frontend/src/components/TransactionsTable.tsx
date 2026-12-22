import { useState } from "react";
import { Link } from "react-router-dom";
import { type Transaction, transactionsApi } from "../api/transactions";
import { longDate, price, rupeesExact, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { TransactionForm } from "./TransactionForm";
import { Button, ErrorNote } from "./ui";

export function TransactionsTable({ items, showFund = true }: { items: Transaction[]; showFund?: boolean }) {
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [confirming, setConfirming] = useState<number | null>(null);
  const remove = useSave(transactionsApi.remove, () => setConfirming(null));
  return (
    <>
      <ErrorNote error={remove.error} />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              {showFund && <th>Fund</th>}
              <th>Type</th>
              <th className="num">Amount</th>
              <th className="num">NAV</th>
              <th className="num">Units</th>
              <th>
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id}>
                <td className="nowrap">
                  {longDate(item.txn_date)}
                  {item.nav_date !== item.txn_date && <span className="sub">NAV of {longDate(item.nav_date)}</span>}
                </td>
                {showFund && (
                  <td>
                    <Link to={`/funds/${item.scheme_code}`}>{item.scheme_name}</Link>
                  </td>
                )}
                <td>
                  {item.txn_type === "BUY" ? "Bought" : "Sold"}
                  {item.sip_id && <span className="sub">SIP</span>}
                </td>
                <td className="num">{rupeesExact(item.amount)}</td>
                <td className="num">{price(item.nav)}</td>
                <td className="num">{units(item.units)}</td>
                <td className="row-actions">
                  {confirming === item.id ? (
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
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <TransactionForm existing={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
