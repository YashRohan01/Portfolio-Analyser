import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router-dom";
import { portfolioApi } from "../api/portfolio";
import { transactionsApi } from "../api/transactions";
import { OpenLots, Sales } from "../components/Lots";
import { Performance } from "../components/Performance";
import { TransactionForm } from "../components/TransactionForm";
import { TransactionsTable } from "../components/TransactionsTable";
import { Button, ErrorNote, Loading } from "../components/ui";
import { longDate, price, rupees, signedRupees, tone, units } from "../lib/format";

export function FundPage() {
  const { scheme = "" } = useParams();
  const [adding, setAdding] = useState(false);
  const fund = useQuery({ queryKey: ["fund", scheme], queryFn: () => portfolioApi.fund(scheme) });
  const transactions = useQuery({
    queryKey: ["transactions", "fund", scheme],
    queryFn: () => transactionsApi.list({ scheme_code: scheme, limit: 500 }),
  });
  if (fund.error) return <ErrorNote error={fund.error} />;
  if (!fund.data) return <Loading what="this fund" />;
  const data = fund.data;
  return (
    <>
      <header className="page-head">
        <h1>{data.scheme_name}</h1>
        <Button kind="primary" onClick={() => setAdding(true)}>
          Add transaction
        </Button>
      </header>
      <dl className="totals">
        <div>
          <dt>Invested</dt>
          <dd>{rupees(data.invested)}</dd>
        </div>
        <div>
          <dt>Worth</dt>
          <dd>{rupees(data.value)}</dd>
        </div>
        <div>
          <dt>Gain on what you hold</dt>
          <dd className={tone(data.unrealised_gain)}>{signedRupees(data.unrealised_gain)}</dd>
        </div>
        <div>
          <dt>Gain from sales</dt>
          <dd className={tone(data.realised_gain)}>{signedRupees(data.realised_gain)}</dd>
        </div>
      </dl>
      <p>
        {units(data.units)} units at an average cost of {price(data.average_cost)}. The NAV on {longDate(data.price_date)} was{" "}
        {price(data.price)}.
      </p>
      <Performance title="Growth of this fund" valueName="This fund" assetType="MUTUAL_FUND" refId={scheme} />
      <OpenLots lots={data.open_lots} />
      <Sales sales={data.sales} />
      {transactions.data && (
        <section>
          <h2>Transactions</h2>
          <TransactionsTable items={transactions.data.items} showFund={false} />
        </section>
      )}
      {adding && <TransactionForm fund={{ scheme_code: data.scheme_code, scheme_name: data.scheme_name }} onClose={() => setAdding(false)} />}
    </>
  );
}
