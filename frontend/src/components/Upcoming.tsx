import { WithLogo } from "./Logo";
import { CalendarClock } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { UpcomingEvent } from "../api/portfolio";
import { daysUntil } from "../lib/due";
import { roughly } from "../lib/sipSize";
import { lowerFirst } from "../lib/format";
import { DueDate } from "./DueDate";
import { Table } from "./Table";
import { Empty, Title } from "./ui";

const KINDS = {
  SIP: { what: "SIP", verb: "Due", page: "/sips" },
  INSTALMENT: { what: "Instalment", verb: "Due", page: "/assets" },
  INTEREST: { what: "Interest you receive", verb: "Paid", page: "/assets" },
  MATURITY: { what: "Matures", verb: "Matures", page: "/assets" },
} as const;

const isLate = (item: UpcomingEvent) => item.what === "MATURITY" && daysUntil(item.on) < 0;

/** `detail` takes the place of what will happen, where every row is about the same thing. */
export function EventName({ item, detail }: { item: UpcomingEvent; detail?: string }) {
  return (
    <WithLogo name={item.name}>
      <Link to={`${KINDS[item.what].page}/${item.ref}`}>{item.name}</Link>
      <span className="sub">{detail ?? (item.what === "SIP" ? `SIP, ${lowerFirst(item.detail)}` : KINDS[item.what].what)}</span>
    </WithLogo>
  );
}

export function EventDate({ item }: { item: UpcomingEvent }) {
  return (
    <>
      <DueDate date={item.on} verb={KINDS[item.what].verb} />
      {isLate(item) && <span className="chip chip-bad">Already matured</span>}
    </>
  );
}

/** SIP purchases, instalments, interest and maturities in one list, nearest first. */
export function Upcoming({ events, pager }: { events: UpcomingEvent[]; pager?: ReactNode }) {
  if (!events.length) {
    return (
      <Empty icon={CalendarClock} title="Payments and maturities will show up here">
        <p>
          Set up a SIP, or add a deposit with its maturity date. Anything less than 5 days away is also shown at the top of the dashboard.
        </p>
      </Empty>
    );
  }
  return (
    <section className="card">
      <Title icon={CalendarClock}>Upcoming</Title>
      <Table
        size="small"
        rows={events}
        rowKey={(item) => `${item.what}-${item.ref}`}
        columns={[
          {
            label: "Investment",
            cell: (item) => <EventName item={item} />,
            bare: true,
          },
          {
            label: "Date",
            brief: "under",
            cell: (item) => <EventDate item={item} />,
          },
          { label: "Amount", brief: "value", cell: (item) => roughly(item), kind: "number" },
        ]}
      />
      {pager}
    </section>
  );
}
