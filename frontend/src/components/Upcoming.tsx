import { Link } from "react-router-dom";
import type { Sip } from "../api/sips";
import { rupees } from "../lib/format";
import { DueDate } from "./DueDate";
import { Table } from "./Table";
import { Empty } from "./ui";

export const upcomingSips = (sips: Sip[]) =>
  sips.filter((sip) => sip.status === "ACTIVE" && sip.next_date).sort((a, b) => a.next_date!.localeCompare(b.next_date!));

/** The next purchase of every running SIP. */
export function Upcoming({ sips }: { sips: Sip[] }) {
  if (!sips.length) {
    return (
      <Empty title="No upcoming purchases">
        <p>
          <Link to="/sips">Set up a SIP</Link> and its next purchase will be listed here.
        </p>
      </Empty>
    );
  }
  return (
    <section className="card">
      <h2>Upcoming purchases</h2>
      <Table
        size="small"
        rows={sips}
        rowKey={(sip) => sip.id}
        columns={[
          {
            label: "Fund",
            cell: (sip) => (
              <>
                <Link to={`/sips/${sip.id}`}>{sip.scheme_name}</Link>
                <span className="sub">{sip.frequency}</span>
              </>
            ),
            bare: true,
          },
          { label: "Date", cell: (sip) => <DueDate date={sip.next_date} /> },
          { label: "Amount", cell: (sip) => rupees(sip.amount), kind: "number" },
        ]}
      />
    </section>
  );
}
