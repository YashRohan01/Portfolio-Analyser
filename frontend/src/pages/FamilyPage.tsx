import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { LayoutDashboard, List, Trophy, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { type Family, familyApi, type FamilySummary } from "../api/family";
import { Allocation } from "../components/Allocation";
import { ChooseMany } from "../components/Choose";
import { Donut } from "../components/Donut";
import { Avatar, FamilyMembers, FamilyName, InviteDialog, NoEmail } from "../components/FamilyMembers";
import { Form } from "../components/Form";
import { Holders, HoldingName, HoldingsTable, holdingKey } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Segments } from "../components/Segments";
import { CardSkeleton, DashboardSkeleton, Handoff } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Totals } from "../components/Totals";
import { Button, Empty, ErrorNote, Field, Title } from "../components/ui";
import { percent, rupees, share, signedRupees, tone } from "../lib/format";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { useSave } from "../lib/useSave";

type Tab = "overview" | "holdings" | "members";

/** The holdings of everybody in the family as one portfolio. The own ones alone are under My portfolio. */
export function FamilyPage() {
  const state = useQuery({ queryKey: ["family"], queryFn: familyApi.get });
  const [inviting, setInviting] = useState(false);
  const family = state.data?.family;
  return (
    <Page
      title="Family portfolio"
      lead={family ? `The holdings of ${family.name}, added up.` : "The holdings of your whole family in one place."}
      actions={
        family?.is_owner && (
          <Button kind="primary" onClick={() => setInviting(true)}>
            <UserPlus size={16} aria-hidden />
            Invite
          </Button>
        )
      }
    >
      <ErrorNote error={state.error} />
      {!!state.data?.invites_waiting && (
        <p className="notice">
          {state.data.invites_waiting === 1
            ? "You have an invite to a family."
            : `You have ${state.data.invites_waiting} invites to families.`}{" "}
          Open the link in the email we sent you to read it and answer.
        </p>
      )}
      {!state.error && (
        <Handoff ready={!!state.data} what="your family" skeleton={<DashboardSkeleton />}>
          {() =>
            family ? (
              <Together key={family.id} family={family} onInvite={() => setInviting(true)} emailReady={state.data!.email_ready} />
            ) : (
              <Start />
            )
          }
        </Handoff>
      )}
      {inviting && <InviteDialog emailReady={!!state.data?.email_ready} onClose={() => setInviting(false)} />}
    </Page>
  );
}

function Start() {
  const [name, setName] = useState("");
  const start = useSave(familyApi.start, undefined, "Family started");
  return (
    <Empty
      icon={Users}
      title="See what your family owns together"
      steps={[
        "Give your family a name.",
        "Invite people by their Kosh username or email. They get an email with a link.",
        "Once they accept, everybody sees each other's investments here, added up. Bank accounts, spending and loans stay private.",
      ]}
      action={
        <Form
          className="narrow"
          submit="Start family"
          onSubmit={() => start.mutate(name.trim())}
          busy={start.isPending}
          error={start.error}
        >
          <FamilyName value={name} onChange={setName} />
        </Form>
      }
    />
  );
}

function Together({ family, onInvite, emailReady }: { family: Family; onInvite: () => void; emailReady: boolean }) {
  const [tab, setTab] = useKept<Tab>("tab", "overview");
  const [picked, setPicked] = useKept<string[]>("members", []);
  // Somebody who was picked may have left since
  const member = picked.filter((id) => family.members.some((item) => item.id === id));
  const summary = useQuery({
    queryKey: ["family-summary", member],
    queryFn: () => familyApi.summary({ member }),
    placeholderData: keepPreviousData,
  });
  const open = (next: Tab) => {
    setTab(next);
    window.scrollTo(0, 0);
  };
  const hasHoldings = !!summary.data && Object.keys(summary.data.by_asset_type).length > 0;
  return (
    <>
      <div className="section-head">
        <Segments
          tabs
          label="Family"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: "overview",
              label: (
                <>
                  <LayoutDashboard size={16} aria-hidden />
                  Overview
                </>
              ),
            },
            {
              value: "holdings",
              label: (
                <>
                  <List size={16} aria-hidden />
                  Holdings
                </>
              ),
            },
            {
              value: "members",
              label: (
                <>
                  <Users size={16} aria-hidden />
                  Members
                  <span className="count">{family.members.length}</span>
                </>
              ),
            },
          ]}
        />
        {tab !== "members" && family.members.length > 1 && (
          <div className="toolbar">
            <Field label="Show">
              {(field) => (
                <ChooseMany
                  {...field}
                  all="Everybody"
                  values={member}
                  choices={family.members.map((item) => ({ value: item.id, label: item.is_you ? `${item.name} (you)` : item.name }))}
                  onChange={setPicked}
                />
              )}
            </Field>
          </div>
        )}
      </div>
      {tab === "members" ? (
        <>
          {family.is_owner && !emailReady && <NoEmail />}
          <FamilyMembers family={family} />
        </>
      ) : (
        <>
          <ErrorNote error={summary.error} />
          {summary.isPending && <CardSkeleton chart />}
          {family.members.length === 1 && (
            <p className="notice">
              {family.is_owner ? "You are the only one here so far, so these are your own holdings." : "Nobody else is in this family now."}{" "}
              {family.is_owner && (
                <button type="button" className="text-button" onClick={onInvite}>
                  Invite somebody
                </button>
              )}
            </p>
          )}
          {summary.data && !hasHoldings && (
            <Empty icon={List} title="No holdings yet">
              <p>As soon as somebody in the family adds a fund, stock, deposit or other asset, it is added up here.</p>
            </Empty>
          )}
          {hasHoldings && tab === "overview" && <Overview summary={summary.data!} member={member} onHoldings={() => open("holdings")} />}
          {hasHoldings && tab === "holdings" && (
            <>
              <section className="card">
                <HoldingsTable
                  key={member.join()}
                  holders
                  name={["family", member]}
                  load={(filter) => familyApi.holdings({ ...filter, member })}
                />
              </section>
              <Allocation name={["family", member]} load={() => familyApi.allocation({ member })} />
            </>
          )}
        </>
      )}
    </>
  );
}

const FEW = 5;

function Overview({ summary, member, onHoldings }: { summary: FamilySummary; member: string[]; onHoldings: () => void }) {
  const largest = useQuery({
    queryKey: ["holdings", "largest", "family", member],
    queryFn: () => familyApi.holdings({ member }),
    placeholderData: keepPreviousData,
  });
  const people = summary.members;
  const slices = people
    .filter((item) => Number(item.totals.value) > 0)
    .map((item, index, all) => ({
      // Two people can have the same name, and the ring tells its parts apart by name
      name: all.filter((other) => other.name === item.name).length > 1 ? `${item.name} (${index + 1})` : item.name,
      value: item.totals.value,
      share: item.share ?? "0",
    }));
  return (
    <>
      <Totals
        totals={summary.total}
        note={`${counted(summary.holding_count, "holding")} of ${counted(people.length, "person", "people")}`}
      />
      <div className="split">
        <Performance
          title="Worth against invested"
          valueName="The family's portfolio"
          who="Together"
          name={`family ${member.join()}`}
          load={(filter) => familyApi.timeline({ ...filter, member })}
        />
        <section className="card">
          <Title icon={Users}>Who holds how much</Title>
          {slices.length > 0 && <Donut slices={slices} label="Who holds how much" />}
        </section>
      </div>
      <section className="card">
        <Title icon={Users}>Each person</Title>
        <Table
          size="medium"
          rows={people}
          rowKey={(item) => item.member_id}
          columns={[
            {
              label: "Name",
              bare: true,
              cell: (item) => (
                <div className="with-avatar">
                  <Avatar name={item.name} />
                  <div>
                    {item.name}
                    {item.is_you && " (you)"}
                    <span className="sub">{counted(item.holding_count, "holding")}</span>
                  </div>
                </div>
              ),
            },
            { label: "Invested", kind: "number", cell: (item) => rupees(item.totals.invested) },
            { label: "Worth", brief: "value", kind: "number", cell: (item) => rupees(item.totals.value) },
            {
              label: "Gain",
              brief: "under",
              kind: "number",
              tone: (item) => tone(item.totals.total_gain),
              cell: (item) => (
                <>
                  {signedRupees(item.totals.total_gain)}
                  <span className={`sub ${tone(item.totals.total_gain)}`}>{percent(item.totals.gain_ratio)}</span>
                </>
              ),
            },
            { label: "Yearly", kind: "number", cell: (item) => percent(item.totals.yearly_return) },
            { label: "Share", kind: "number", cell: (item) => share(item.share) },
          ]}
        />
      </section>
      <div className="halves">
        <Allocation title="Where it is" ring name={["family", member]} load={() => familyApi.allocation({ member })} />
        <section className="card">
          <div className="section-head">
            <Title icon={Trophy}>Largest holdings</Title>
            <button type="button" className="text-button" onClick={onHoldings}>
              All holdings
            </button>
          </div>
          <ErrorNote error={largest.error} />
          <Table
            size="small"
            rows={(largest.data?.items ?? []).slice(0, FEW)}
            rowKey={holdingKey}
            columns={[
              { label: "Name", bare: true, cell: (item) => <HoldingName item={item} /> },
              { label: "Held by", cell: (item) => <Holders item={item} /> },
              { label: "Worth", brief: "value", kind: "number", cell: (item) => rupees(item.value) },
            ]}
          />
        </section>
      </div>
    </>
  );
}
