import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { transactionsApi } from "../api/transactions";
import { AddTransaction } from "../components/AddTransaction";
import { Page } from "../components/Layout";
import { Pager } from "../components/Pager";
import { StockTransactions } from "../components/StockTransactions";
import { TransactionsTable } from "../components/TransactionsTable";
import { Empty, ErrorNote, Loading } from "../components/ui";

const PAGE = 50;

export function TransactionsPage() {
  const [kind, setKind] = useState<"fund" | "stock">("fund");
  return (
    <Page title="Transactions" actions={<AddTransaction key={kind} start={kind} />}>
      <div className="segments tabs" role="tablist" aria-label="Transactions">
        <button type="button" role="tab" aria-selected={kind === "fund"} onClick={() => setKind("fund")}>
          Mutual funds
        </button>
        <button type="button" role="tab" aria-selected={kind === "stock"} onClick={() => setKind("stock")}>
          Stocks and ETFs
        </button>
      </div>
      {kind === "fund" ? <FundTransactions /> : <StockTransactions />}
    </Page>
  );
}

function FundTransactions() {
  const [offset, setOffset] = useState(0);
  const page = useQuery({
    queryKey: ["transactions", offset],
    queryFn: () => transactionsApi.list({ limit: PAGE, offset }),
    placeholderData: keepPreviousData,
  });
  if (page.error) return <ErrorNote error={page.error} />;
  if (!page.data) return <Loading what="transactions" />;
  if (!page.data.total) {
    return (
      <Empty title="No mutual fund transactions yet">
        <p>Add each purchase or sale from your statement.</p>
      </Empty>
    );
  }
  return (
    <section className="card">
      <div className="section-head">
        <h2>Mutual funds</h2>
        <span className="hint">{page.data.total} in total</span>
      </div>
      <TransactionsTable items={page.data.items} />
      <Pager offset={offset} size={PAGE} total={page.data.total} onChange={setOffset} />
    </section>
  );
}
