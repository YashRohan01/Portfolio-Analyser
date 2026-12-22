import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type StockTransaction, stocksApi } from "../api/stocks";
import { holdingLink, STOCK } from "../lib/assets";
import { longDate, price, rupeesExact, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { Pager } from "./Pager";
import { RowActions } from "./RowActions";
import { StockForm } from "./StockForm";
import { Table } from "./Table";
import { Empty, ErrorNote, Loading } from "./ui";

const PAGE = 50;

/** Trades exactly as they were entered, of one stock or of all. */
export function StockTransactions({ symbol }: { symbol?: string }) {
  const [offset, setOffset] = useState(0);
  const [editing, setEditing] = useState<StockTransaction | null>(null);
  const remove = useSave(stocksApi.remove, undefined, "Transaction deleted");
  const page = useQuery({
    queryKey: ["stock-transactions", symbol, offset],
    queryFn: () => stocksApi.transactions({ symbol, limit: PAGE, offset }),
    placeholderData: keepPreviousData,
  });
  if (page.error) return <ErrorNote error={page.error} />;
  if (!page.data) return <Loading what="trades" />;
  if (!page.data.total) {
    return (
      <Empty title="No stocks or ETFs yet">
        <p>Add each buy and sell from your contract notes. Splits, bonuses and dividends are filled in for you.</p>
      </Empty>
    );
  }
  return (
    <section className="card">
      <div className="section-head">
        <h2>{symbol ? "Transactions" : "Stocks and ETFs"}</h2>
        <span className="hint">{page.data.total} in total</span>
      </div>
      <ErrorNote error={remove.error} />
      <Table
        size={symbol ? "medium" : "large"}
        rows={page.data.items}
        rowKey={(item) => item.id}
        columns={[
          !symbol && {
            label: "Stock",
            cell: (item) => (
              <>
                <Link to={holdingLink(STOCK, item.symbol)!}>{item.name}</Link>
                <span className="sub">{item.symbol}</span>
              </>
            ),
            bare: true,
          },
          { label: "Date", cell: (item) => longDate(item.trade_date) },
          {
            label: "Type",
            cell: (item) => (
              <span className={`chip ${item.txn_type === "BUY" ? "chip-good" : "chip-bad"}`}>
                {item.txn_type === "BUY" ? "Bought" : "Sold"}
              </span>
            ),
          },
          { label: "Shares", cell: (item) => units(item.quantity), kind: "code" },
          { label: "Price", cell: (item) => price(item.price), kind: "code" },
          { label: "Charges", cell: (item) => rupeesExact(item.charges), kind: "number" },
          { label: "Amount", cell: (item) => rupeesExact(item.amount), kind: "number" },
          {
            label: "Actions",
            kind: "actions",
            cell: (item) => (
              <RowActions
                of={`the trade of ${longDate(item.trade_date)}`}
                onEdit={() => setEditing(item)}
                onDelete={() => remove.mutate(item.id)}
                busy={remove.isPending}
              />
            ),
          },
        ]}
      />
      <Pager offset={offset} size={PAGE} total={page.data.total} onChange={setOffset} />
      {editing && <StockForm existing={editing} onClose={() => setEditing(null)} />}
    </section>
  );
}
