import type { Id } from "../api/client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarClock, CalendarSync, CreditCard, Landmark, PiggyBank } from "lucide-react";
import { type CSSProperties, useState } from "react";
import { Link } from "react-router-dom";
import { accountsApi, type Planned } from "../api/accounts";
import { rupees } from "../lib/format";
import { roughly } from "../lib/sipSize";
import { AccountName } from "./AccountCards";
import { DueDate } from "./DueDate";
import { plannedOutline } from "../lib/outlines";
import { Handoff, Unknown, useKnown } from "./Skeleton";
import { Button, ErrorNote, Title } from "./ui";

const FEW = 5;
const KINDS: Record<Planned["kind"], { icon: typeof Landmark; what: string; color: string; to: (ref: string) => string }> = {
  SIP: { icon: CalendarSync, what: "SIP", color: "var(--series-1)", to: (ref) => `/sips/${ref}` },
  INSTALMENT: { icon: PiggyBank, what: "Instalment", color: "var(--series-2)", to: (ref) => `/assets/${ref}` },
  EMI: { icon: Landmark, what: "Loan EMI", color: "var(--series-5)", to: () => "/wealth" },
  CARD_BILL: { icon: CreditCard, what: "Card bill", color: "var(--series-4)", to: (ref) => `/accounts/${ref}` },
};

/** What will leave the chosen accounts next: the next payment of every SIP, deposit, loan and card. */
export function PlannedPayments({ accounts }: { accounts: Id[] }) {
  const [all, setAll] = useState(false);
  const planned = useQuery({
    queryKey: ["planned", accounts],
    queryFn: () => accountsApi.planned({ account_id: accounts }),
    placeholderData: keepPreviousData,
  });
  const { month, total } = useKnown(planned.data, plannedOutline);
  return (
    <section className="card">
      <div>
        <Title icon={CalendarClock}>Upcoming planned payments</Title>
        {total > 0 && (
          <span className="hint">
            <Unknown waiting={!planned.data}>{rupees(month)} in the next 30 days</Unknown>
          </span>
        )}
      </div>
      <ErrorNote error={planned.error} />
      <Handoff data={planned.data} outline={plannedOutline} error={planned.error}>
        {({ items, total }) => (
          <>
            <ul className="records">
              {(all ? items : items.slice(0, FEW)).map((item) => {
                const { icon: Icon, what, color, to } = KINDS[item.kind];
                return (
                  <li key={`${item.kind}-${item.ref}`} className="record">
                    <span className="round-icon" style={{ "--color": color } as CSSProperties}>
                      <Icon size={18} aria-hidden />
                    </span>
                    <span className="record-what">
                      <Link to={to(item.ref)}>{item.name}</Link>
                      <span className="sub">{what}</span>
                      <span className="sub">
                        {item.account_id === null ? "No account chosen" : <AccountName id={item.account_id} name={item.account_name!} />}
                      </span>
                    </span>
                    <span className="record-money">
                      <b className="down">{item.is_estimate ? roughly(item) : `−${rupees(item.amount)}`}</b>
                      <DueDate date={item.on} />
                    </span>
                  </li>
                );
              })}
            </ul>
            {!total && (
              <p className="hint">
                Nothing is planned from here. A SIP, a recurring deposit, a loan EMI or a card bill shows up with its date.
              </p>
            )}
            {items.length > FEW && !all && (
              <div>
                <Button onClick={() => setAll(true)}>Show {items.length - FEW} more</Button>
              </div>
            )}
          </>
        )}
      </Handoff>
    </section>
  );
}
