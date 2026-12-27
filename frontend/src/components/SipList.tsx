import { WithLogo } from "./Logo";
import { CalendarSync, Pencil } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type Sip, sipsApi } from "../api/sips";
import { DueDate } from "./DueDate";
import { EditSip } from "./EditSip";
import { HoldingLines } from "./HoldingLines";
import { Menu } from "./Menu";
import { usePages } from "./Pager";
import { SipPerformance } from "./SipPerformance";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { Empty, ErrorNote, Title } from "./ui";
import { lowerFirst, rupees, signedRupees, tone } from "../lib/format";
import { sizeText } from "../lib/sipSize";
import { sipsOutline } from "../lib/outlines";

export const SIP_STATUS: Record<Sip["status"], string> = {
  ACTIVE: "Running",
  PAUSED: "Paused",
  STOPPED: "Stopped",
  FINISHED: "Finished",
};

export const SIP_CHIP: Record<Sip["status"], string> = {
  ACTIVE: "chip-good",
  PAUSED: "chip-wait",
  STOPPED: "",
  FINISHED: "",
};

const gainOf = (sip: Sip) => Number(sip.value) - Number(sip.invested);

/** What is invested regularly, with past and upcoming purchases. */
export function SipList() {
  const sips = usePages(["sips"], sipsApi.list);
  const [editing, setEditing] = useState<Sip | null>(null);
  return (
    <>
      <ErrorNote error={sips.error} />
      <Handoff data={sips.data} outline={sipsOutline} error={sips.error} what="your SIPs">
        {({ items, total, any_bought: started }) => (
          <>
            {total === 0 && (
              <Empty
                icon={CalendarSync}
                title="Set up a SIP once, and its purchases add themselves"
                steps={[
                  "Pick a fund, stock or ETF, the amount and how often you invest.",
                  "Check the list of purchase dates. Skip, move or correct any of them, or add one in between.",
                  "From then on, each purchase is added as soon as the price of that day is known.",
                ]}
              />
            )}
            {total > 0 && (
              <section className="card">
                <Title icon={CalendarSync}>Your SIPs</Title>
                <Table
                  rows={items}
                  rowKey={(sip) => sip.id}
                  columns={[
                    {
                      label: "Investment",
                      cell: (sip) => (
                        <WithLogo name={sip.name ?? "SIP"}>
                          <Link to={`/sips/${sip.id}`}>{sip.name}</Link>
                          <span className="sub">
                            {sizeText(sip)} {lowerFirst(sip.frequency)}
                          </span>
                        </WithLogo>
                      ),
                      bare: true,
                    },
                    { label: "Status", cell: (sip) => <span className={`chip ${SIP_CHIP[sip.status]}`}>{SIP_STATUS[sip.status]}</span> },
                    { label: "Next purchase", brief: "under", cell: (sip) => <DueDate date={sip.next_date} /> },
                    {
                      label: "Invested",
                      cell: (sip) => (
                        <>
                          {rupees(sip.invested)}
                          <span className="sub">
                            {sip.posted_count} {sip.posted_count === 1 ? "purchase" : "purchases"}
                          </span>
                        </>
                      ),
                      kind: "number",
                    },
                    { label: "Worth", brief: "value", cell: (sip) => rupees(sip.value), kind: "number" },
                    { label: "Gain", cell: (sip) => signedRupees(gainOf(sip)), kind: "number", tone: (sip) => tone(gainOf(sip)) },
                    {
                      label: "Actions",
                      kind: "actions",
                      cell: (sip) =>
                        sip.status !== "STOPPED" && (
                          <Menu
                            label={`Actions for ${sip.name}`}
                            items={[{ label: "Edit or delete", icon: Pencil, onSelect: () => setEditing(sip) }]}
                          />
                        ),
                    },
                  ]}
                />
                {sips.pager}
              </section>
            )}
            {started && <SipPerformance title="All SIPs together" valueName="Your SIPs" />}
            {started && <HoldingLines title="Value of each SIP" load={sipsApi.lines} name="sips" />}
          </>
        )}
      </Handoff>
      {editing && <EditSip sip={editing} onClose={() => setEditing(null)} onDeleted={() => setEditing(null)} />}
    </>
  );
}
