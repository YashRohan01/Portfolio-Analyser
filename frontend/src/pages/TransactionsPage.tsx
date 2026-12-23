import { ArrowLeftRight } from "lucide-react";
import { useKept } from "../lib/place";
import { transactionsApi } from "../api/transactions";
import { AddTransaction } from "../components/AddTransaction";
import { Page } from "../components/Layout";
import { usePages } from "../components/Pager";
import { Segments } from "../components/Segments";
import { Handoff } from "../components/Skeleton";
import { StockTransactions } from "../components/StockTransactions";
import { TransactionsTable } from "../components/TransactionsTable";
import { Empty, ErrorNote, Title } from "../components/ui";
import { transactionsOutline } from "../lib/outlines";

const KINDS = [
  { value: "fund", label: "Mutual funds" },
  { value: "stock", label: "Stocks and ETFs" },
] as const;

export function TransactionsPage() {
  const [kind, setKind] = useKept<"fund" | "stock">("tab", "fund");
  return (
    <Page
      title="Transactions"
      lead="Every purchase and sale of your funds, stocks and ETFs."
      actions={<AddTransaction key={kind} start={kind} />}
    >
      <Segments tabs label="Transactions" options={KINDS} value={kind} onChange={setKind} />
      {kind === "fund" ? <FundTransactions /> : <StockTransactions />}
    </Page>
  );
}

function FundTransactions() {
  const page = usePages(["transactions"], transactionsApi.list);
  if (page.error) return <ErrorNote error={page.error} />;
  return (
    <Handoff data={page.data} outline={transactionsOutline} what="transactions">
      {({ items, total }) =>
        total ? (
          <section className="card">
            <div className="section-head">
              <Title icon={ArrowLeftRight}>Mutual funds</Title>
              <span className="hint">{total} in total</span>
            </div>
            <TransactionsTable items={items} />
            {page.pager}
          </section>
        ) : (
          <Empty
            icon={ArrowLeftRight}
            title="Every fund you buy or sell is listed here"
            steps={[
              "Open the statement from your fund house, CAMS or KFintech.",
              "Press “Add transaction” and enter the fund, the date and the amount.",
              "The NAV of that day is filled in. Type your own price if the statement shows another one.",
            ]}
          />
        )
      }
    </Handoff>
  );
}
