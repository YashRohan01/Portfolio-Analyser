import { FileText, List, ListChecks } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { type StatementImport, statementsApi } from "../api/statements";
import { AccountName } from "../components/AccountCards";
import { AddStatements } from "../components/AddStatements";
import { ImportStatement } from "../components/ImportStatement";
import { Page } from "../components/Layout";
import { usePages } from "../components/Pager";
import { RowActions } from "../components/RowActions";
import { Handoff } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Empty, ErrorNote, Title } from "../components/ui";
import { rupees } from "../lib/format";
import { counted } from "../lib/parts";
import { periodOf } from "../lib/period";
import { statementsOutline } from "../lib/outlines";
import { useSave } from "../lib/useSave";

export function StatementsPage() {
  const page = usePages(["statements"], statementsApi.list);
  const navigate = useNavigate();
  const remove = useSave(
    (item: StatementImport) => statementsApi.remove(item.id),
    undefined,
    (item) => (item.status === "REVIEW" ? "Statement removed" : "Import undone"),
  );
  return (
    <Page
      title="Statements"
      lead="Fill in the past of your accounts. Give several statements at once, and Kosh finds the account of each."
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
                "Press “Import statements” and choose as many as you like, of one bank or several. Kosh finds the account of each, and you confirm it.",
                "Say what the payees were for that Kosh doesn't know. You can leave any of them open.",
              ]}
            >
              <p>What you typed or spoke before is recognised, so nothing is counted twice.</p>
            </Empty>
          ) : (
            <section className="card">
              <div className="section-head">
                <Title icon={FileText}>Imported</Title>
                <AddStatements statements={items.filter((item) => item.status === "REVIEW")} />
              </div>
              <ErrorNote reveal error={remove.error} />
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
                  {
                    label: "Actions",
                    kind: "actions",
                    cell: (item) => {
                      const inReview = item.status === "REVIEW";
                      return (
                        <RowActions
                          of={`the statement of ${periodOf(item)}`}
                          more={[
                            inReview
                              ? { label: "Sort and add", icon: ListChecks, onSelect: () => navigate(`/statements/${item.id}`) }
                              : { label: "See transactions", icon: List, onSelect: () => navigate(`/accounts/${item.account_id}`) },
                          ]}
                          deleteLabel={inReview ? "Hold to delete" : "Hold to delete with its transactions"}
                          onDelete={() => remove.mutate(item)}
                          busy={remove.isPending}
                        />
                      );
                    },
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
