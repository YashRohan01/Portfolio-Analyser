import { Link } from "react-router-dom";
import type { AssetEvent } from "../api/assets";
import type { Sip } from "../api/sips";
import { daysUntil } from "../lib/due";
import { lowerFirst, rupees } from "../lib/format";
import { DueDate } from "./DueDate";
import { Table } from "./Table";
import { Empty } from "./ui";

export type UpcomingEvent = {
  key: string;
  link: string;
  name: string;
  detail: string;
  date: string;
  amount: string | null;
  verb: "Due" | "Matures" | "Paid";
};

const ASSET_EVENTS = {
  MATURITY: { what: "Matures", verb: "Matures" },
  INSTALMENT: { what: "Instalment", verb: "Due" },
  INTEREST: { what: "Interest you receive", verb: "Paid" },
} as const;

/** SIP purchases, instalments, interest and maturities in one list, nearest first. */
export function upcomingEvents(sips: Sip[], assets: AssetEvent[]): UpcomingEvent[] {
  const purchases = sips
    .filter((sip) => sip.status === "ACTIVE" && sip.next_date)
    .map((sip) => ({
      key: `sip-${sip.id}`,
      link: `/sips/${sip.id}`,
      name: sip.scheme_name ?? "SIP",
      detail: `SIP, ${lowerFirst(sip.frequency)}`,
      date: sip.next_date!,
      amount: sip.amount,
      verb: "Due" as const,
    }));
  const others = assets.map((item) => ({
    key: `asset-${item.investment_id}-${item.what}`,
    link: `/assets/${item.investment_id}`,
    name: item.name,
    detail: ASSET_EVENTS[item.what].what,
    date: item.on,
    amount: item.amount,
    verb: ASSET_EVENTS[item.what].verb,
  }));
  return [...purchases, ...others].sort((a, b) => a.date.localeCompare(b.date));
}

const isLate = (item: UpcomingEvent) => item.verb === "Matures" && daysUntil(item.date) < 0;

export function matured(events: UpcomingEvent[]): string | null {
  const count = events.filter(isLate).length;
  if (!count) return null;
  return count === 1 ? "1 investment has matured. Record what you received" : `${count} investments have matured. Record what you received`;
}

export function Upcoming({ events }: { events: UpcomingEvent[] }) {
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
        rowKey={(item) => item.key}
        columns={[
          {
            label: "Investment",
            cell: (item) => (
              <>
                <Link to={item.link}>{item.name}</Link>
                <span className="sub">{item.detail}</span>
              </>
            ),
            bare: true,
          },
          {
            label: "Date",
            cell: (item) => (
              <>
                <DueDate date={item.date} verb={item.verb} />
                {isLate(item) && <span className="chip chip-bad">Already matured</span>}
              </>
            ),
          },
          { label: "Amount", cell: (item) => rupees(item.amount), kind: "number" },
        ]}
      />
    </section>
  );
}
