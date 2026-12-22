import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { transactionsApi } from "../api/transactions";
import { TransactionForm } from "../components/TransactionForm";
import { TransactionsTable } from "../components/TransactionsTable";
import { Button, Empty, ErrorNote, Loading } from "../components/ui";

const PAGE = 50;

export function TransactionsPage() {
  const [adding, setAdding] = useState(false);
  const [offset, setOffset] = useState(0);
  const page = useQuery({
    queryKey: ["transactions", offset],
    queryFn: () => transactionsApi.list({ limit: PAGE, offset }),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <header className="page-head">
        <h1>Mutual fund transactions</h1>
        <Button kind="primary" onClick={() => setAdding(true)}>
          Add transaction
        </Button>
      </header>
      <ErrorNote error={page.error} />
      {page.isPending && <Loading what="transactions" />}
      {page.data?.total === 0 && (
        <Empty title="No transactions yet">
          <p>Add each purchase or sale from your statement.</p>
        </Empty>
      )}
      {!!page.data?.items.length && <TransactionsTable items={page.data.items} />}
      {!!page.data && page.data.total > PAGE && (
        <div className="actions">
          <Button disabled={offset === 0} onClick={() => setOffset(offset - PAGE)}>
            Newer
          </Button>
          <Button disabled={offset + PAGE >= page.data.total} onClick={() => setOffset(offset + PAGE)}>
            Older
          </Button>
        </div>
      )}
      {adding && <TransactionForm onClose={() => setAdding(false)} />}
    </>
  );
}
