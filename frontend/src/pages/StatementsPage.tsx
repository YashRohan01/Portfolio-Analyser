import { FileText } from "lucide-react";
import { Link } from "react-router-dom";
import { type StatementImport, statementsApi } from "../api/statements";
import { AccountName } from "../components/AccountCards";
import { ImportStatement } from "../components/ImportStatement";
import { Page } from "../components/Layout";
import { usePages } from "../components/Pager";
import { Handoff } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Empty, ErrorNote, Title } from "../components/ui";
import { longDate, rupees } from "../lib/format";
import { counted } from "../lib/parts";
import { statementsOutline } from "../lib/outlines";

export const periodOf = ({ since, until }: Pick<StatementImport, "since" | "until">) =>
  since === until ? longDate(since) : `${longDate(since)} to ${longDate(until)}`;

export function StatementsPage() {
  const page = usePages(["statements"], statementsApi.list);
  return (
    <Page
      title="Statements"
      lead="Fill in the past of your accounts from the statements your bank gives you."
      actions={<ImportStatement primary />}
    >
      <ErrorNote error={page.error} />
      <Handoff data={page.data} outline={statementsOutline} error={page.error} what="your statements">
        {({ items, total }) =>
          total === 0 ? (
            <Empty
              icon={FileText}
              title="Your first statement brings its whole history with it"
              steps={[
                "Download a statement from your bank or card as PDF, Excel or CSV. Any period works.",
                "Press “Import statement” and enter its password if it has one.",
                "Say what the payees were for that Kosh doesn't know. You can leave any of them open.",
              ]}
            >
              <p>What you typed or spoke before is recognised, so nothing is counted twice.</p>
            </Empty>
          ) : (
            <section className="card">
              <Title icon={FileText}>Imported</Title>
              <Table
                size="medium"
                rows={items}
                rowKey={(item) => item.id}
                columns={[
                  {
                    label: "Statement",
                    bare: true,
                    cell: (item) => (
                      <>
                        <Link to={`/statements/${item.id}`}>{periodOf(item)}</Link>
                        <span className="sub">{item.file_name}</span>
                      </>
                    ),
                  },
                  { label: "Account", cell: (item) => <AccountName id={item.account_id} name={item.account_name} /> },
                  { label: "Money out", kind: "number", cell: (item) => rupees(item.money_out) },
                  { label: "Money in", kind: "number", cell: (item) => rupees(item.money_in) },
                  {
                    label: "Status",
                    brief: "under",
                    cell: (item) =>
                      item.status === "SAVED" ? (
                        <span className="chip chip-good">Added</span>
                      ) : (
                        <span className="chip chip-wait">{item.asks ? `${counted(item.asks, "payee")} to sort` : "Ready to add"}</span>
                      ),
                  },
                ]}
              />
              {page.pager}
            </section>
          )
        }
      </Handoff>
    </Page>
  );
}
