import { CalendarSync, Pause, Play, Repeat, SkipForward } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type Recurring, recurringApi } from "../api/recurring";
import { AccountName } from "../components/AccountCards";
import { AddRecurring } from "../components/AddRecurring";
import { useCategories } from "../components/CategoryFields";
import { DueDate } from "../components/DueDate";
import { Page } from "../components/Layout";
import { WithLogo } from "../components/Logo";
import { usePages } from "../components/Pager";
import { RecurringForm } from "../components/RecurringForm";
import { RowActions } from "../components/RowActions";
import { Handoff } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Empty, ErrorNote, Title } from "../components/ui";
import { longDate, rupees } from "../lib/format";
import { recurringOutline } from "../lib/outlines";
import { PAYMENT_KINDS, paymentIcon } from "../lib/recurring";
import { roughly } from "../lib/sipSize";
import { useSave } from "../lib/useSave";

/** Where this one is changed, and what the link says. A recurring payment is changed right here. */
const HOME: Partial<Record<Recurring["kind"], string>> = { SIP: "Open SIP", INSTALMENT: "Open deposit", EMI: "See loans" };

export function RecurringPage() {
  const [editing, setEditing] = useState<Recurring | null>(null);
  const categories = useCategories();
  const page = usePages(["recurring"], recurringApi.list);
  const pause = useSave(
    (item: Recurring) => recurringApi.pause(item.ref, item.status !== "PAUSED"),
    undefined,
    (item) => (item.status === "PAUSED" ? `${item.name} runs again` : `${item.name} paused`),
  );
  const skip = useSave(
    (item: Recurring) => recurringApi.skip(item.ref),
    undefined,
    (item) => `${item.name} on ${longDate(item.next_date)} skipped`,
  );
  const remove = useSave((item: Recurring) => recurringApi.remove(item.ref), undefined, "Recurring payment deleted");
  const isBusy = pause.isPending || skip.isPending || remove.isPending;
  return (
    <Page
      title="Recurring payments"
      lead="What leaves your accounts again and again: rent, subscriptions, SIPs, deposits and EMIs."
      actions={<AddRecurring />}
    >
      <ErrorNote error={page.error ?? pause.error ?? skip.error ?? remove.error} />
      <Handoff data={page.data} outline={recurringOutline} error={page.error} what="your recurring payments">
        {({ items, total, month }) =>
          total ? (
            <section className="card">
              <div>
                <Title icon={Repeat}>All recurring payments</Title>
                <span className="hint">{rupees(month)} in the next 30 days</span>
              </div>
              <Table
                size="large"
                rows={items}
                rowKey={(item) => `${item.kind}-${item.ref}-${item.next_date}-${item.amount}`}
                columns={[
                  {
                    label: "Payment",
                    bare: true,
                    cell: (item) => (
                      <WithLogo
                        name={item.issuer ?? item.name}
                        isin={item.isin}
                        icon={paymentIcon({ kind: item.kind, category_id: item.plan?.category_id ?? null }, categories.data ?? [])}
                      >
                        {item.kind === "PAYMENT" ? item.name : <Link to={PAYMENT_KINDS[item.kind].to(item.ref)}>{item.name}</Link>}
                        <span className="sub">
                          {item.kind === "PAYMENT" ? (item.into ? `Into ${item.into}` : null) : PAYMENT_KINDS[item.kind].what}
                        </span>
                      </WithLogo>
                    ),
                  },
                  {
                    label: "How often",
                    cell: (item) => (
                      <>
                        <Often text={item.frequency} />
                        {item.plan && <span className="sub">{paidText(item.plan.paid_count, item.plan.end_date)}</span>}
                      </>
                    ),
                  },
                  {
                    label: "Next payment",
                    brief: "under",
                    cell: (item) =>
                      item.status === "ACTIVE" ? (
                        <DueDate date={item.next_date} />
                      ) : (
                        <span className="chip">{item.status === "PAUSED" ? "Paused" : "Finished"}</span>
                      ),
                  },
                  {
                    label: "Paid from",
                    cell: (item) => (
                      <>
                        {item.account_id === null ? "No account chosen" : <AccountName id={item.account_id} name={item.account_name!} />}
                        {!item.is_deducted && <span className="sub">Not taken out by itself</span>}
                      </>
                    ),
                  },
                  {
                    label: "Amount",
                    brief: "value",
                    kind: "number",
                    cell: (item) => (item.is_estimate ? roughly(item) : rupees(item.amount)),
                  },
                  {
                    label: "Actions",
                    kind: "actions",
                    cell: (item) =>
                      item.kind === "PAYMENT" ? (
                        <RowActions
                          of={item.name}
                          onEdit={() => setEditing(item)}
                          onDelete={() => remove.mutate(item)}
                          busy={isBusy}
                          more={[
                            item.status !== "FINISHED" && {
                              label: item.status === "PAUSED" ? "Resume" : "Pause",
                              icon: item.status === "PAUSED" ? Play : Pause,
                              onSelect: () => pause.mutate(item),
                            },
                            item.status === "ACTIVE" && {
                              label: "Skip the next one",
                              icon: SkipForward,
                              onSelect: () => skip.mutate(item),
                            },
                          ]}
                        />
                      ) : (
                        <Link to={PAYMENT_KINDS[item.kind].to(item.ref)}>{HOME[item.kind]}</Link>
                      ),
                  },
                ]}
              />
              {page.pager}
              <p className="hint">Deleting a recurring payment stops it. What it has paid so far stays in your accounts.</p>
            </section>
          ) : (
            <Empty
              icon={CalendarSync}
              title="Set a payment up once, and it is taken from your account on its day"
              steps={[
                "Enter what is paid, such as rent or a subscription, and how much.",
                "Choose something it goes into, such as a SIP, a PPF account or a loan, or nothing at all.",
                "Pick the account and how often. From then on each payment is recorded by itself.",
              ]}
            />
          )
        }
      </Handoff>
      {editing && <RecurringForm existing={editing} onClose={() => setEditing(null)} />}
    </Page>
  );
}

/** "Every 3 months" stays on one line. What follows it, such as the weekday, may go below. */
function Often({ text }: { text: string }) {
  const start = /^Every (\d+ )?\w+/.exec(text)?.[0] ?? "";
  return (
    <>
      <span className="one-line">{start}</span>
      {text.slice(start.length)}
    </>
  );
}

const paidText = (count: number, end: string | null) =>
  [count ? `Paid ${count === 1 ? "once" : `${count} times`}` : "Not paid yet", end && `until ${longDate(end)}`].filter(Boolean).join(", ");
