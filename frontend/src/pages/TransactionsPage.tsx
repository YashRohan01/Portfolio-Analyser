import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { transactionsApi } from "../api/transactions";
import { Page } from "../components/Layout";
import { AddTransaction } from "../components/AddTransaction";
import { TransactionsTable } from "../components/TransactionsTable";
import { Button, Empty, ErrorNote, Loading } from "../components/ui";

const PAGE = 50;

export function TransactionsPage() {
  const [offset, setOffset] = useState(0);
  const page = useQuery({
    queryKey: ["transactions", offset],
    queryFn: () => transactionsApi.list({ limit: PAGE, offset }),
    placeholderData: keepPreviousData,
  });
  return (
    <Page title="Transactions" actions={<AddTransaction />}>
      <ErrorNote error={page.error} />
      {page.isPending && <Loading what="transactions" />}
      {page.data?.total === 0 && (
        <Empty title="No transactions yet">
          <p>Add each purchase or sale from your statement.</p>
        </Empty>
      )}
      {!!page.data?.items.length && (
        <section className="card">
          <div className="section-head">
            <h2>Mutual funds</h2>
            <span className="hint">{page.data.total} in total</span>
          </div>
          <TransactionsTable items={page.data.items} />
        </section>
      )}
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
    </Page>
  );
}
