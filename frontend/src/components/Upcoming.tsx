import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { UpcomingEvent } from "../api/portfolio";
import { daysUntil } from "../lib/due";
import { lowerFirst, rupees } from "../lib/format";
import { DueDate } from "./DueDate";
import { Table } from "./Table";
import { Empty } from "./ui";

const KINDS = {
  SIP: { what: "SIP", verb: "Due", page: "/sips" },
  INSTALMENT: { what: "Instalment", verb: "Due", page: "/assets" },
  INTEREST: { what: "Interest you receive", verb: "Paid", page: "/assets" },
  MATURITY: { what: "Matures", verb: "Matures", page: "/assets" },
} as const;

const isLate = (item: UpcomingEvent) => item.what === "MATURITY" && daysUntil(item.on) < 0;

/** SIP purchases, instalments, interest and maturities in one list, nearest first. */
export function Upcoming({ events, pager }: { events: UpcomingEvent[]; pager?: ReactNode }) {
  if (!events.length) {
    return (
      <Empty title="Nothing coming up">
        <p>SIP purchases, deposit instalments, interest and maturities will be listed here.</p>
      </Empty>
    );
  }
  return (
    <section className="card">
      <h2>Upcoming</h2>
      <Table
        size="small"
        rows={events}
        rowKey={(item) => `${item.what}-${item.ref}`}
        columns={[
          {
            label: "Investment",
            cell: (item) => (
              <>
                <Link to={`${KINDS[item.what].page}/${item.ref}`}>{item.name}</Link>
                <span className="sub">{item.what === "SIP" ? `SIP, ${lowerFirst(item.detail)}` : KINDS[item.what].what}</span>
              </>
            ),
            bare: true,
          },
          {
            label: "Date",
            cell: (item) => (
              <>
                <DueDate date={item.on} verb={KINDS[item.what].verb} />
                {isLate(item) && <span className="chip chip-bad">Already matured</span>}
              </>
            ),
          },
          { label: "Amount", cell: (item) => rupees(item.amount), kind: "number" },
        ]}
      />
      {pager}
    </section>
  );
}
