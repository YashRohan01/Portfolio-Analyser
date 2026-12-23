import type { Id } from "../api/client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { accountsApi } from "../api/accounts";
import { rupees } from "../lib/format";
import { PAYMENT_KINDS, paymentIcon } from "../lib/recurring";
import { roughly } from "../lib/sipSize";
import { AddRecurring } from "./AddRecurring";
import { AccountName } from "./AccountCards";
import { useCategories } from "./CategoryFields";
import { DueDate } from "./DueDate";
import { Logo } from "./Logo";
import { plannedOutline } from "../lib/outlines";
import { Handoff, Unknown, useKnown } from "./Skeleton";
import { Button, ErrorNote, Title } from "./ui";

const FEW = 5;

/** What will leave the chosen accounts next: the next payment of every plan, deposit, loan and card. */
export function PlannedPayments({ accounts }: { accounts: Id[] }) {
  const [all, setAll] = useState(false);
  const planned = useQuery({
    queryKey: ["planned", accounts],
    queryFn: () => accountsApi.planned({ account_id: accounts }),
    placeholderData: keepPreviousData,
  });
  const categories = useCategories();
  const { month, total } = useKnown(planned.data, plannedOutline);
  return (
    <section className="card">
      <div className="section-head">
        <div>
          <Title icon={CalendarClock}>Upcoming planned payments</Title>
          {total > 0 && (
            <span className="hint">
              <Unknown waiting={!planned.data}>{rupees(month)} in the next 30 days</Unknown>
            </span>
          )}
        </div>
        <Link to="/recurring">See all recurring</Link>
      </div>
      <ErrorNote error={planned.error} />
      <Handoff data={planned.data} outline={plannedOutline} error={planned.error}>
        {({ items, total }) => (
          <>
            <ul className="records">
              {(all ? items : items.slice(0, FEW)).map((item) => {
                const { what, to } = PAYMENT_KINDS[item.kind];
                return (
                  <li key={`${item.kind}-${item.ref}`} className="record">
                    <Logo name={item.issuer ?? item.name} isin={item.isin} icon={paymentIcon(item, categories.data ?? [])} />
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
                Nothing is planned from here. Rent, a subscription, a SIP, a deposit, a loan EMI or a card bill shows up with its date.
              </p>
            )}
            <div className="actions">
              {items.length > FEW && (
                <Button aria-expanded={all} onClick={() => setAll(!all)}>
                  {all ? "Show fewer" : `Show ${items.length - FEW} more`}
                </Button>
              )}
              <AddRecurring look="plain" />
            </div>
          </>
        )}
      </Handoff>
    </section>
  );
}
