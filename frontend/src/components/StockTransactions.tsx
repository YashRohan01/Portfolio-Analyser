import { ArrowLeftRight, ChartCandlestick } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type StockTransaction, stocksApi } from "../api/stocks";
import { holdingLink, STOCK } from "../lib/assets";
import { longDate, price, rupeesExact, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { of, tradesOutline } from "../lib/outlines";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { RowActions } from "./RowActions";
import { Handoff } from "./Skeleton";
import { StockForm } from "./StockForm";
import { Table } from "./Table";
import { Empty, ErrorNote, Title } from "./ui";

/** Trades exactly as they were entered, of one stock or of all. */
export function StockTransactions({ symbol }: { symbol?: string }) {
  const [editing, setEditing] = useState<StockTransaction | null>(null);
  const remove = useSave(stocksApi.remove, undefined, "Transaction deleted");
  const page = usePages(["stock-transactions", symbol], (filter) => stocksApi.transactions({ symbol, ...filter }));
  if (page.error) return <ErrorNote error={page.error} />;
  return (
    <>
      <Handoff data={page.data} outline={of(tradesOutline, symbol)} what="trades">
        {({ items, total }) =>
          total === 0 ? (
            <Empty
              icon={ChartCandlestick}
              title="Every share and ETF you buy or sell is listed here"
              steps={[
                "Open the contract notes from your broker.",
                "Press “Add transaction” and enter the date, the number of shares and the price of each trade.",
                "Splits, bonuses and dividends since then are filled in for you.",
              ]}
            />
          ) : (
            <section className="card">
              <div className="section-head">
                <Title icon={ArrowLeftRight}>{symbol ? "Transactions" : "Stocks and ETFs"}</Title>
                <span className="hint">{total} in total</span>
              </div>
              <ErrorNote error={remove.error} />
              <Table
                size={symbol ? "medium" : "large"}
                rows={items}
                rowKey={(item) => item.id}
                columns={[
                  !symbol && {
                    label: "Stock",
                    cell: (item) => (
                      <WithLogo name={item.name}>
                        <Link to={holdingLink(STOCK, item.symbol)!}>{item.name}</Link>
                        <span className="sub">{item.symbol}</span>
                      </WithLogo>
                    ),
                    bare: true,
                  },
                  { label: "Date", brief: "under", cell: (item) => longDate(item.trade_date) },
                  {
                    label: "Type",
                    brief: "under",
                    cell: (item) => (
                      <span className={`chip ${item.txn_type === "BUY" ? "chip-good" : "chip-bad"}`}>
                        {item.txn_type === "BUY" ? "Bought" : "Sold"}
                      </span>
                    ),
                  },
                  { label: "Shares", cell: (item) => units(item.quantity), kind: "code" },
                  { label: "Price", cell: (item) => price(item.price), kind: "code" },
                  { label: "Charges", cell: (item) => rupeesExact(item.charges), kind: "number" },
                  { label: "Amount", brief: "value", cell: (item) => rupeesExact(item.amount), kind: "number" },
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
              {page.pager}
            </section>
          )
        }
      </Handoff>
      {editing && <StockForm existing={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
