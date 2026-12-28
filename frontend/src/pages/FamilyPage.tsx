import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Eye, LayoutDashboard, List, Trophy, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { type Family, familyApi, type FamilySummary } from "../api/family";
import { Allocation } from "../components/Allocation";
import { ChooseMany } from "../components/Choose";
import { Donut } from "../components/Donut";
import { Avatar, FamilyMembers, FamilyName, InviteDialog, NoEmail } from "../components/FamilyMembers";
import { FamilyPrivacy, PrivacyBefore } from "../components/FamilyPrivacy";
import { Form } from "../components/Form";
import { Holders, HoldingName, HoldingsTable, holdingKey } from "../components/HoldingsTable";
import { Page } from "../components/Layout";
import { Performance } from "../components/Performance";
import { Segments } from "../components/Segments";
import { Handoff, Unknown, useKnown } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Totals } from "../components/Totals";
import { Button, Empty, ErrorNote, Field, Title } from "../components/ui";
import { percent, rupees, share, signedRupees, tone } from "../lib/format";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { useSave } from "../lib/useSave";
import { familyOutline, familySummaryOutline, holdingsOutline, of } from "../lib/outlines";

type Tab = "overview" | "holdings" | "members" | "privacy";

/** The holdings of everybody in the family as one portfolio. The own ones alone are under My portfolio. */
export function FamilyPage() {
  const state = useQuery({ queryKey: ["family"], queryFn: familyApi.get });
  const [inviting, setInviting] = useState(false);
  const { family } = useKnown(state.data, familyOutline);
  return (
    <Page
      title="Family portfolio"
      lead={
        family ? (
          <>
            The holdings of <Unknown waiting={!state.data}>{family.name}</Unknown>, added up. Each person decides what the others see.
          </>
        ) : (
          "The holdings of your whole family in one place."
        )
      }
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
      <Handoff data={state.data} outline={familyOutline} error={state.error} what="your family">
        {({ family, invites_waiting: waiting, email_ready }) => (
          <>
            {waiting > 0 && (
              <p className="notice">
                {waiting === 1 ? "You have an invite to a family." : `You have ${waiting} invites to families.`} Open the link in the email
                we sent you to read it and answer.
              </p>
            )}
            {family ? <Together key={family.id} family={family} onInvite={() => setInviting(true)} emailReady={email_ready} /> : (
              <>
                <Start />
                <PrivacyBefore />
              </>
            )}
          </>
        )}
      </Handoff>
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
        "Once they accept, everybody sees each other's investments here, added up. Bank accounts, spending and loans stay private, and you can hide any investment, from everybody or from one person.",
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
  const hasHoldings = (data: FamilySummary) => Object.keys(data.by_asset_type).length > 0;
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
            {
              value: "privacy",
              label: (
                <>
                  <Eye size={16} aria-hidden />
                  Privacy
                </>
              ),
            },
          ]}
        />
        {(tab === "overview" || tab === "holdings") && family.members.length > 1 && (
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
      {tab === "privacy" ? (
        <FamilyPrivacy others={family.members.filter((item) => !item.is_you)} />
      ) : tab === "members" ? (
        <>
          {family.is_owner && !emailReady && <NoEmail />}
          <FamilyMembers family={family} />
        </>
      ) : (
        <>
          <ErrorNote error={summary.error} />
          {family.members.length === 1 && (
            <p className="notice">
              {family.is_owner ? "You are the only one here so far, so these are your own holdings, as the others will see them." : "Nobody else is in this family now."}{" "}
              {family.is_owner && (
                <button type="button" className="text-button" onClick={onInvite}>
                  Invite somebody
                </button>
              )}
            </p>
          )}
          <Handoff data={summary.data} outline={of(familySummaryOutline, member)} error={summary.error}>
            {(summary) => (
              <>
                {!hasHoldings(summary) && (
                  <Empty icon={List} title="No holdings yet">
                    <p>As soon as somebody in the family adds a fund, stock, deposit or other asset, it is added up here.</p>
                  </Empty>
                )}
                {hasHoldings(summary) && tab === "overview" && (
                  <Overview summary={summary} member={member} onHoldings={() => open("holdings")} />
                )}
                {hasHoldings(summary) && tab === "holdings" && (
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
          </Handoff>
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
          <Handoff data={largest.data} outline={of(holdingsOutline, "largest", "family", member)} error={largest.error}>
            {({ items }) => (
              <Table
                size="small"
                rows={items.slice(0, FEW)}
                rowKey={holdingKey}
                columns={[
                  { label: "Name", bare: true, cell: (item) => <HoldingName item={item} /> },
                  { label: "Held by", cell: (item) => <Holders item={item} /> },
                  { label: "Worth", brief: "value", kind: "number", cell: (item) => rupees(item.value) },
                ]}
              />
            )}
          </Handoff>
        </section>
      </div>
    </>
  );
}
