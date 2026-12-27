import { ArrowLeftRight } from "lucide-react";
import { transactionsApi } from "../api/transactions";
import { transactionsOutline } from "../lib/outlines";
import { usePages } from "./Pager";
import { Handoff } from "./Skeleton";
import { TransactionsTable } from "./TransactionsTable";
import { Empty, ErrorNote, Title } from "./ui";

/** Every purchase and sale of a fund. */
export function FundTransactions({ title = "Mutual funds" }: { title?: string }) {
  const page = usePages(["transactions"], transactionsApi.list);
  if (page.error) return <ErrorNote error={page.error} />;
  return (
    <Handoff data={page.data} outline={transactionsOutline} what="transactions">
      {({ items, total }) =>
        total ? (
          <section className="card">
            <div className="section-head">
              <Title icon={ArrowLeftRight}>{title}</Title>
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
