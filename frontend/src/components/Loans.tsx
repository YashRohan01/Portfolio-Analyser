import { useQuery } from "@tanstack/react-query";
import { IndianRupee, Plus } from "lucide-react";
import { useState } from "react";
import { type Loan, loansApi } from "../api/loans";
import { longDate, rupees } from "../lib/format";
import { useSave } from "../lib/useSave";
import { DueDate } from "./DueDate";
import { LoanForm, OwedForm } from "./LoanForm";
import { RowActions } from "./RowActions";
import { Bone } from "./Skeleton";
import { Table } from "./Table";
import { Button, ErrorNote } from "./ui";

type Open = { what: "add" } | { what: "edit" | "owed"; loan: Loan };

export function Loans() {
  const [open, setOpen] = useState<Open | null>(null);
  const loans = useQuery({ queryKey: ["loans"], queryFn: loansApi.list });
  const remove = useSave(loansApi.remove, undefined, "Loan deleted");
  const close = () => setOpen(null);
  return (
    <section className="card anchor" id="loans">
      <div className="section-head">
        <h2>Loans</h2>
        <Button onClick={() => setOpen({ what: "add" })}>
          <Plus size={16} aria-hidden />
          Add loan
        </Button>
      </div>
      <ErrorNote error={loans.error ?? remove.error} />
      {loans.isPending && <Bone height={3} />}
      {loans.data?.length === 0 && <p className="hint">Add what you owe on a home, car or personal loan to see your true total.</p>}
      {!!loans.data?.length && (
        <Table
          size="medium"
          rows={loans.data}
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
            { label: "Next EMI", cell: (item) => item.next_due && <DueDate date={item.next_due} /> },
            {
              label: "Owed",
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
      {open?.what === "add" && <LoanForm onClose={close} />}
      {open?.what === "edit" && <LoanForm existing={open.loan} onClose={close} />}
      {open?.what === "owed" && <OwedForm loan={open.loan} onClose={close} />}
    </section>
  );
}
