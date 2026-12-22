import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { portfolioApi } from "../api/portfolio";
import { Allocation } from "../components/Allocation";
import { HoldingLines } from "../components/HoldingLines";
import { HoldingsTable } from "../components/HoldingsTable";
import { Performance } from "../components/Performance";
import { Headline, Totals } from "../components/Totals";
import { TransactionForm } from "../components/TransactionForm";
import { Button, Empty, ErrorNote, Loading } from "../components/ui";

export function DashboardPage() {
  const [adding, setAdding] = useState(false);
  const summary = useQuery({ queryKey: ["summary"], queryFn: () => portfolioApi.summary() });
  const holdings = useQuery({ queryKey: ["holdings"], queryFn: () => portfolioApi.holdings() });
  const error = summary.error ?? holdings.error;
  if (error) return <ErrorNote error={error} />;
  if (!summary.data || !holdings.data) return <Loading what="your portfolio" />;

  const dialog = adding && <TransactionForm onClose={() => setAdding(false)} />;
  if (!holdings.data.length) {
    return (
      <>
        <h1 className="headline">Start with one purchase</h1>
        <Empty title="Your portfolio is empty">
          <p>Add a mutual fund purchase from any date. The NAV of that day is filled in for you.</p>
          <Button kind="primary" onClick={() => setAdding(true)}>
            Add transaction
          </Button>
        </Empty>
        {dialog}
      </>
    );
  }
  return (
    <>
      <header className="page-head">
        <Headline totals={summary.data.total} />
        <Button kind="primary" onClick={() => setAdding(true)}>
          Add transaction
        </Button>
        <Totals totals={summary.data.total} />
      </header>
      <Performance title="Growth of your portfolio" valueName="Your portfolio" />
      <section>
        <h2>What you hold</h2>
        <HoldingsTable holdings={holdings.data} />
      </section>
      <HoldingLines title="Value of each holding" />
      <Allocation />
      {dialog}
    </>
  );
}
