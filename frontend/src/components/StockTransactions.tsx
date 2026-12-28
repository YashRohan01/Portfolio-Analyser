import { ArrowLeftRight, ChartCandlestick } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Id } from "../api/client";
import { type StockTransaction, stocksApi } from "../api/stocks";
import { holdingLink, STOCK } from "../lib/assets";
import { longDate, price, rupeesExact, units } from "../lib/format";
import { useSave } from "../lib/useSave";
import { of, tradesOutline } from "../lib/outlines";
import { AccountLine } from "./AccountCards";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { RowActions } from "./RowActions";
import { Handoff } from "./Skeleton";
import { StockForm } from "./StockForm";
import { Table } from "./Table";
import { Empty, ErrorNote, Title } from "./ui";

/** Trades exactly as they were entered, of one stock or of all. */
export function StockTransactions({ symbol, marked }: { symbol?: string; marked?: Id }) {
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
              <TradesTable items={items} showStock={!symbol} marked={marked} />
              {page.pager}
            </section>
          )
        }
      </Handoff>
    </>
  );
}

export function TradesTable({ items, showStock, marked }: { items: StockTransaction[]; showStock?: boolean; marked?: Id }) {
  const [editing, setEditing] = useState<StockTransaction | null>(null);
  const remove = useSave(stocksApi.remove, undefined, "Transaction deleted");
  return (
    <>
      <ErrorNote reveal error={remove.error} />
      <Table
        size={showStock ? "large" : "medium"}
        rows={items}
        marked={marked}
        rowKey={(item) => item.id}
        columns={[
          showStock && {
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
              <>
                <span className={`chip ${item.txn_type === "BUY" ? "chip-good" : "chip-bad"}`}>
                  {item.txn_type === "SELL" ? "Sold" : item.sip_id ? "SIP purchase" : "Bought"}
                </span>
                {showStock && <AccountLine id={item.account_id} />}
              </>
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
      {editing && <StockForm existing={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
