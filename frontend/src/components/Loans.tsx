import { useQuery } from "@tanstack/react-query";
import { IndianRupee, Plus } from "lucide-react";
import { useState } from "react";
import { type Loan, loansApi } from "../api/loans";
import { longDate, rupees } from "../lib/format";
import { useSave } from "../lib/useSave";
import { DueDate } from "./DueDate";
import { LoanForm, OwedForm } from "./LoanForm";
import { RowActions } from "./RowActions";
import { loansOutline } from "../lib/outlines";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { Button, ErrorNote, Fold } from "./ui";

type Open = { what: "add" } | { what: "edit" | "owed"; loan: Loan };

const summaryOf = (loans: Loan[]) =>
  loans.length
    ? `${rupees(loans.reduce((sum, item) => sum + Number(item.owed), 0))} owed on ${loans.length === 1 ? loans[0].name : `${loans.length} loans`}`
    : "A home, car or personal loan belongs in your total too";

/** Opens the loans and goes there, from a link higher up on the page. */
export function showLoans() {
  const loans = document.getElementById("loans");
  loans?.querySelector("details")?.setAttribute("open", "");
  loans?.scrollIntoView?.({ behavior: "smooth" });
}

export function Loans() {
  const [open, setOpen] = useState<Open | null>(null);
  const loans = useQuery({ queryKey: ["loans"], queryFn: loansApi.list });
  const remove = useSave(loansApi.remove, undefined, "Loan deleted");
  const close = () => setOpen(null);
  return (
    <section className="anchor" id="loans">
      <ErrorNote error={loans.error ?? remove.error} />
      <Handoff data={loans.data} outline={loansOutline} error={loans.error}>
        {(loans) => (
          <Fold card title="Loans" summary={summaryOf(loans)} remember="loans">
            {!loans.length && (
              <p className="hint">
                Enter what your lender says you still owe. Your total wealth goes down by it, and you are told before each EMI is due.
              </p>
            )}
            {loans.length > 0 && (
              <Table
                size="medium"
                rows={loans}
                rowKey={(item) => item.id}
                columns={[
                  {
                    label: "Loan",
                    bare: true,
                    cell: (item) => (
                      <>
                        {item.name}
                        {item.lender && <span className="sub">{item.lender}</span>}
                      </>
                    ),
                  },
                  {
                    label: "EMI",
                    cell: (item) =>
                      item.emi && (
                        <>
                          {rupees(item.emi)}
                          {item.account_name && <span className="sub">from {item.account_name}</span>}
                        </>
                      ),
                  },
                  { label: "Next EMI", brief: "under", cell: (item) => item.next_due && <DueDate date={item.next_due} /> },
                  {
                    label: "Owed",
                    brief: "value",
                    kind: "number",
                    cell: (item) => (
                      <>
                        {rupees(item.owed)}
                        <span className="sub">on {longDate(item.updated_on)}</span>
                      </>
                    ),
                  },
                  {
                    label: "Actions",
                    kind: "actions",
                    cell: (item) => (
                      <RowActions
                        of={item.name}
                        onEdit={() => setOpen({ what: "edit", loan: item })}
                        onDelete={() => remove.mutate(item.id)}
                        busy={remove.isPending}
                        more={[{ label: "Update amount owed", icon: IndianRupee, onSelect: () => setOpen({ what: "owed", loan: item }) }]}
                      />
                    ),
                  },
                ]}
              />
            )}
            <div>
              <Button onClick={() => setOpen({ what: "add" })}>
                <Plus size={16} aria-hidden />
                Add loan
              </Button>
            </div>
          </Fold>
        )}
      </Handoff>
      {open?.what === "add" && <LoanForm onClose={close} />}
      {open?.what === "edit" && <LoanForm existing={open.loan} onClose={close} />}
      {open?.what === "owed" && <OwedForm loan={open.loan} onClose={close} />}
    </section>
  );
}
