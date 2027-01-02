import { CalendarSync, Pause, Play, Repeat, SkipForward } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { loansApi } from "../api/loans";
import { type Recurring, recurringApi } from "../api/recurring";
import { AccountName } from "../components/AccountCards";
import { AddRecurring } from "../components/AddRecurring";
import { useCategories } from "../components/CategoryFields";
import { DueDate } from "../components/DueDate";
import { useHoldingActions } from "../components/HoldingActions";
import { Page } from "../components/Layout";
import { LoadFirst } from "../components/LoadFirst";
import { LoanForm } from "../components/LoanForm";
import { WithLogo } from "../components/Logo";
import { usePages } from "../components/Pager";
import { CheckPayment, type Shown } from "../components/PaymentTerms";
import { RecurringForm, termsOf } from "../components/RecurringForm";
import { RowActions } from "../components/RowActions";
import { Handoff } from "../components/Skeleton";
import { useSipActions } from "../components/SipActions";
import { Table } from "../components/Table";
import { Empty, ErrorNote, Title } from "../components/ui";
import { INVESTMENT } from "../lib/assets";
import { longDate, rupees } from "../lib/format";
import { recurringOutline } from "../lib/outlines";
import { dayAfterNext } from "../lib/recurrence";
import { PAYMENT_KINDS, paymentIcon } from "../lib/recurring";
import { roughly } from "../lib/sipSize";
import { useSave } from "../lib/useSave";

type Asked = "pause" | "resume" | "skip" | "stop";

const NOTES: Record<Asked, (item: Recurring) => string | undefined> = {
  pause: () => "Payments that fall due meanwhile are left out.",
  resume: () => undefined,
  skip: (item) => `Only the payment on ${longDate(item.next_date)} is left out. After that it goes on as before.`,
  stop: () => "What it has paid so far stays in your accounts.",
};

function termsAfter(item: Recurring, what: Asked): Shown {
  const now = termsOf(item);
  if (what === "skip") return { ...now, next_date: item.plan && dayAfterNext(item.next_date!, item.plan) };
  return { ...now, next_date: undefined, status: ({ pause: "PAUSED", resume: "ACTIVE", stop: "STOPPED" } as const)[what] };
}

export function RecurringPage() {
  const [editing, setEditing] = useState<Recurring | null>(null);
  const categories = useCategories();
  const page = usePages(["recurring"], recurringApi.list);
  const [asked, setAsked] = useState<{ what: Asked; item: Recurring } | null>(null);
  const done = () => setAsked(null);
  const pause = useSave(
    (item: Recurring) => recurringApi.pause(item.ref, item.status !== "PAUSED"),
    done,
    (item) => (item.status === "PAUSED" ? `${item.name} runs again` : `${item.name} paused`),
  );
  const skip = useSave(
    (item: Recurring) => recurringApi.skip(item.ref),
    done,
    (item) => `${item.name} on ${longDate(item.next_date)} skipped`,
  );
  const remove = useSave((item: Recurring) => recurringApi.remove(item.ref), done, "Recurring payment deleted");
  const change = asked && { pause, resume: pause, skip, stop: remove }[asked.what];
  const sips = useSipActions();
  const [loan, setLoan] = useState<Recurring | null>(null);
  const removeLoan = useSave((item: Recurring) => loansApi.remove(item.ref), undefined, "Loan deleted");
  const deposits = useHoldingActions();
  /** The rest belong to something of their own, which is what the menu changes. */
  const others = (item: Recurring) => {
    if (item.kind === "SIP") return sips.actions({ id: item.ref, name: item.name });
    if (item.kind === "INSTALMENT") return deposits.actions({ asset_type: INVESTMENT, ref: item.ref, name: item.name });
    return (
      <RowActions
        of={item.name}
        editLabel="Edit loan"
        onEdit={() => setLoan(item)}
        deleteLabel="Hold to delete loan"
        onDelete={() => removeLoan.mutate(item)}
        busy={removeLoan.isPending}
      />
    );
  };
  return (
    <Page
      title="Recurring payments"
      lead="What leaves your accounts again and again: rent, subscriptions, SIPs, deposits and EMIs."
      actions={<AddRecurring />}
    >
      <ErrorNote error={page.error ?? removeLoan.error} />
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
                          onAskDelete={() => setAsked({ what: "stop", item })}
                          more={[
                            item.status !== "FINISHED" && {
                              label: item.status === "PAUSED" ? "Resume" : "Pause",
                              icon: item.status === "PAUSED" ? Play : Pause,
                              onSelect: () => setAsked({ what: item.status === "PAUSED" ? "resume" : "pause", item }),
                            },
                            item.status === "ACTIVE" && {
                              label: "Skip the next one",
                              icon: SkipForward,
                              onSelect: () => setAsked({ what: "skip", item }),
                            },
                          ]}
                        />
                      ) : (
                        others(item)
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
      {sips.dialogs}
      {deposits.dialogs}
      {loan && (
        <LoadFirst title={`Edit ${loan.name}`} of={["loans"]} load={loansApi.list} onClose={() => setLoan(null)}>
          {(loans) => <LoanForm existing={loans.find((item) => item.id === loan.ref)} onClose={() => setLoan(null)} />}
        </LoadFirst>
      )}
      {asked && (
        <CheckPayment
          name={asked.item.name}
          issuer={asked.item.issuer}
          before={termsOf(asked.item)}
          after={termsAfter(asked.item, asked.what)}
          note={NOTES[asked.what](asked.item)}
          hold={asked.what === "stop" ? "Hold to delete" : undefined}
          busy={change!.isPending}
          error={change!.error}
          onConfirm={() => change!.mutate(asked.item)}
          onClose={() => {
            change!.reset();
            done();
          }}
        />
      )}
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
