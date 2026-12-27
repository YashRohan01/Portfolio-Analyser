import { useQuery } from "@tanstack/react-query";
import { ChartLine, Layers, Pencil } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { type GoalDetail, type GoalLink, goalsApi } from "../api/goals";
import { usualAccount } from "../components/AccountField";
import { Choose } from "../components/Choose";
import { ExpectedReturns } from "../components/ExpectedReturns";
import { Form } from "../components/Form";
import { GoalForm } from "../components/GoalForm";
import { GoalChip, GoalProgress } from "../components/GoalStatus";
import { HoldButton } from "../components/HoldButton";
import { Page } from "../components/Layout";
import { LineChart } from "../components/LineChart";
import { WithLogo } from "../components/Logo";
import { Handoff, useKnown } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Button, Dialog, Ending, ErrorNote, Field, Fold, Title } from "../components/ui";
import { useAccounts } from "../lib/accounts";
import { holdingLink } from "../lib/assets";
import { longDate, rupees, share, yearlyRate } from "../lib/format";
import { goalOutline } from "../lib/outlines";
import { counted } from "../lib/parts";
import { useSave } from "../lib/useSave";

const PARENT = { to: "/goals", label: "Goals" };

export function GoalPage() {
  const id = useParams().id!;
  const goal = useQuery({ queryKey: ["goals", "one", id], queryFn: () => goalsApi.get(id) });
  const [open, setOpen] = useState<"edit" | "returns" | null>(null);
  const known = useKnown(goal.data, goalOutline(id));
  if (goal.error && !goal.data) {
    return (
      <Page title="Goal" parent={PARENT}>
        <ErrorNote error={goal.error} />
      </Page>
    );
  }
  return (
    <Page
      title={known.name}
      waiting={!goal.data && "Goal"}
      parent={PARENT}
      actions={
        <Button kind="primary" onClick={() => setOpen("edit")}>
          <Pencil size={16} aria-hidden />
          Edit goal
        </Button>
      }
    >
      <Handoff data={goal.data} outline={goalOutline(id)} what="the goal">
        {(goal) => <Details goal={goal} onReturns={() => setOpen("returns")} />}
      </Handoff>
      {goal.data && open === "edit" && <GoalForm existing={goal.data} onClose={() => setOpen(null)} />}
      {open === "returns" && <ExpectedReturns onClose={() => setOpen(null)} />}
    </Page>
  );
}

const SERIES = [
  { key: "expected", name: "Expected", color: "var(--series-1)" },
  { key: "low", name: "Low", color: "var(--series-2)", dashed: true },
  { key: "high", name: "High", color: "var(--series-4)", dashed: true },
  { key: "target", name: "Needed, with rising prices", color: "var(--series-5)" },
];

function Details({ goal, onReturns }: { goal: GoalDetail; onReturns: () => void }) {
  const navigate = useNavigate();
  const [asking, setAsking] = useState<GoalLink | null>(null);
  const done = useSave(() => goalsApi.setDone(goal.id, !goal.done_on), undefined, goal.done_on ? "The goal is open again" : "The goal is done");
  const remove = useSave(() => goalsApi.remove(goal.id), () => navigate("/goals"), "Goal deleted");
  const { past } = goal;
  const isOpen = !goal.is_due && !goal.done_on;
  return (
    <>
      <ErrorNote error={done.error ?? remove.error} />
      {goal.links
        .filter((link) => link.sold !== null)
        .map((link) => (
          <p key={link.id} className="notice">
            {rupees(link.sold)} of the part of {link.name} that counts here was sold.{" "}
            <button type="button" className="text-button" onClick={() => setAsking(link)}>
              Say where the money went
            </button>
          </p>
        ))}
      <section className="card">
        <p>
          <GoalChip goal={goal} />
        </p>
        <GoalProgress goal={goal} />
      </section>
      <dl className="stats">
        <div>
          <dt>Needed</dt>
          <dd>{rupees(goal.target)}</dd>
          <dd>
            On {longDate(goal.target_date)}. In the prices of {longDate(goal.priced_on)} it is {rupees(goal.target_amount)}
          </dd>
        </div>
        <div>
          <dt>Counts today</dt>
          <dd>{rupees(goal.now)}</dd>
          <dd>In {counted(goal.links.length, "place")}</dd>
        </div>
        <div>
          <dt>Added each month</dt>
          <dd>{rupees(goal.each_month)}</dd>
          <dd>{Number(goal.monthly) ? `${rupees(goal.monthly)} of it besides SIPs and other payments` : "Through SIPs and other payments"}</dd>
        </div>
        {isOpen && (
          <div>
            <dt>Expected</dt>
            <dd>{rupees(goal.expected)}</dd>
            <dd>
              Between {rupees(goal.low)} and {rupees(goal.high)}
            </dd>
          </div>
        )}
      </dl>
      {goal.points.length > 1 && (
        <section className="card">
          <div className="section-head">
            <Title icon={ChartLine}>What it can become</Title>
            <button type="button" className="text-button" onClick={onReturns}>
              Change expected returns
            </button>
          </div>
          <LineChart label={`What ${goal.name} can become`} rows={goal.points} series={SERIES} />
          <p className="hint">
            An estimate with the returns you expect, not a promise.
            {past &&
              ` In every period of ${counted(past.years, "year")} since ${longDate(past.since)}, a ${past.index} index fund brought between ${share(past.low)} and ${share(past.high)} a year. The middle was ${share(past.middle)}.`}
          </p>
        </section>
      )}
      <section className="card">
        <Title icon={Layers}>What counts for it</Title>
        {goal.links.length ? (
          <Table
            size="medium"
            rows={goal.links}
            rowKey={(link) => `${link.asset_type} ${link.ref}`}
            columns={[
              {
                label: "Name",
                bare: true,
                cell: (link) => (
                  <WithLogo name={link.name}>
                    <Link to={link.asset_type === "ACCOUNT" ? `/accounts/${link.ref}` : holdingLink(link.asset_type, link.ref)!}>
                      {link.name}
                    </Link>
                    <span className="sub">{link.is_gone ? "You don't have it any more" : link.detail}</span>
                  </WithLogo>
                ),
              },
              {
                label: "Part",
                kind: "number",
                cell: (link) => (link.share === null ? `Up to ${rupees(link.amount)}` : `${Number(link.share)}%`),
              },
              { label: "Worth today", brief: "value", kind: "number", cell: (link) => rupees(link.value) },
              { label: "Each month", kind: "number", cell: (link) => (Number(link.each_month) ? rupees(link.each_month) : "–") },
              {
                label: "Return a year",
                kind: "number",
                cell: (link) => (
                  <>
                    {yearlyRate(link.rate)}
                    <span className="sub">{link.rate_is_own ? "Its own rate" : "Expected"}</span>
                  </>
                ),
              },
            ]}
          />
        ) : (
          <p className="hint">Nothing yet. Press “Edit goal” and tick the funds, stocks, deposits or accounts you have put aside for it.</p>
        )}
        {goal.links
          .filter((link) => isOpen && link.matures_on && link.matures_on > goal.target_date)
          .map((link) => (
            <p key={link.ref} className="hint">
              {link.name} matures on {longDate(link.matures_on)}, after the goal. It counts with what it is worth on the day of the goal.
            </p>
          ))}
      </section>
      <Fold card title={goal.done_on ? "Open again or delete" : "Finish or delete"}>
       <div className="endings">
        <Ending
          text={
            goal.done_on
              ? "Open it again to follow it, with the same investments."
              : "Once you have paid for it. What counted for it is then free for other goals."
          }
        >
          <Button disabled={done.isPending} onClick={() => done.mutate(undefined)}>
            {goal.done_on ? "Open again" : "Mark as done"}
          </Button>
        </Ending>
        <Ending text="Deletes only the goal. Your investments and accounts stay as they are.">
          <HoldButton className="button button-danger" disabled={remove.isPending} onConfirm={() => remove.mutate(undefined)}>
            Hold to delete
          </HoldButton>
        </Ending>
       </div>
      </Fold>
      {asking && <SaleForm link={asking} onClose={() => setAsking(null)} />}
    </>
  );
}

const SPENT = "spent";

function SaleForm({ link, onClose }: { link: GoalLink; onClose: () => void }) {
  const accounts = useAccounts().data?.filter((item) => !item.closed_on && item.type !== "CREDIT_CARD") ?? [];
  const [where, setWhere] = useState<string | null>(null);
  const value = where ?? usualAccount(accounts) ?? SPENT;
  const save = useSave(() => goalsApi.answerSale(link.id!, value === SPENT ? null : value), onClose, "Saved");
  return (
    <Dialog title="Where did the money go?" onClose={onClose} narrow>
      <Form submit="Save answer" onSubmit={() => save.mutate(undefined)} busy={save.isPending} error={save.error}>
        <p>
          {rupees(link.sold)} from {link.name} counted for this goal.
        </p>
        <Field label="It is now" hint="In an account it still counts for the goal">
          {(field) => (
            <Choose
              {...field}
              value={value}
              choices={[...accounts.map((item) => ({ value: item.id, label: `In ${item.name}` })), { value: SPENT, label: "Spent, or used for something else" }]}
              onChange={setWhere}
            />
          )}
        </Field>
      </Form>
    </Dialog>
  );
}
