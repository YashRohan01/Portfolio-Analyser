import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { transactionsApi } from "../api/transactions";
import { AddTransaction } from "../components/AddTransaction";
import { Page } from "../components/Layout";
import { Pager } from "../components/Pager";
import { Segments } from "../components/Segments";
import { CardSkeleton, Handoff } from "../components/Skeleton";
import { StockTransactions } from "../components/StockTransactions";
import { TransactionsTable } from "../components/TransactionsTable";
import { Empty, ErrorNote } from "../components/ui";

const PAGE = 50;
const KINDS = [
  { value: "fund", label: "Mutual funds" },
  { value: "stock", label: "Stocks and ETFs" },
] as const;

export function TransactionsPage() {
  const [kind, setKind] = useState<"fund" | "stock">("fund");
  return (
    <Page title="Transactions" actions={<AddTransaction key={kind} start={kind} />}>
      <Segments tabs label="Transactions" options={KINDS} value={kind} onChange={setKind} />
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
  return (
    <Handoff ready={!!page.data} what="transactions" skeleton={<CardSkeleton rows={8} />}>
      {() =>
        page.data!.total ? (
          <section className="card">
            <div className="section-head">
              <h2>Mutual funds</h2>
              <span className="hint">{page.data!.total} in total</span>
            </div>
            <TransactionsTable items={page.data!.items} />
            <Pager offset={offset} size={PAGE} total={page.data!.total} onChange={setOffset} />
          </section>
        ) : (
          <Empty title="No mutual fund transactions yet">
            <p>Add each purchase or sale from your statement.</p>
          </Empty>
        )
      }
    </Handoff>
  );
}
