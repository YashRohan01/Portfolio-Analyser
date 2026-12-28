import { WithLogo } from "./Logo";
import { CalendarSync, ChartCandlestick, Coins, Layers, type LucideIcon, PiggyBank } from "lucide-react";
import { Link } from "react-router-dom";
import { type Sip, type SipKind, sipsApi } from "../api/sips";
import { DueDate } from "./DueDate";
import { HoldingLines } from "./HoldingLines";
import { usePages } from "./Pager";
import { RecurringDeposits } from "./RecurringDeposits";
import { Segments } from "./Segments";
import { useSipActions } from "./SipActions";
import { SipPerformance } from "./SipPerformance";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { Empty, ErrorNote, Title } from "./ui";
import { lowerFirst, rupees, signedRupees, tone } from "../lib/format";
import { sizeText } from "../lib/sipSize";
import { of, sipsOutline } from "../lib/outlines";
import { useKept } from "../lib/place";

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

type Part = { value: "ALL" | "RD" | SipKind; label: string; icon: LucideIcon };
type SipPart = Part & { value: "ALL" | SipKind };

const PARTS: Part[] = [
  { value: "ALL", label: "All SIPs", icon: CalendarSync },
  { value: "FUND", label: "Mutual funds", icon: Coins },
  { value: "STOCK", label: "Stocks", icon: ChartCandlestick },
  { value: "ETF", label: "ETFs", icon: Layers },
  { value: "RD", label: "Recurring deposits", icon: PiggyBank },
];
const OPTIONS = PARTS.map(({ value, label, icon: Icon }) => ({
  value,
  label: (
    <>
      <Icon size={16} aria-hidden />
      {label}
    </>
  ),
}));

/** What is invested regularly, with a part for each kind. */
export function SipList() {
  const [picked, setPicked] = useKept<Part["value"]>("sips of", "ALL");
  const part = PARTS.find(({ value }) => value === picked) ?? PARTS[0];
  return (
    <>
      <Segments tabs label="Kinds of SIPs" options={OPTIONS} value={picked} onChange={setPicked} />
      {part.value === "RD" ? <RecurringDeposits /> : <Sips key={part.value} part={part as SipPart} />}
    </>
  );
}

const EXAMPLES: Record<SipKind, string> = { FUND: "mutual fund", STOCK: "stock", ETF: "ETF" };

/** The SIPs of one kind, or all of them, with past and upcoming purchases. */
function Sips({ part: { value, label, icon } }: { part: SipPart }) {
  const kind = value === "ALL" ? undefined : value;
  const sips = usePages(["sips", value], (page) => sipsApi.list({ kind, ...page }));
  const { actions, dialogs } = useSipActions();
  return (
    <>
      <ErrorNote error={sips.error} />
      <Handoff data={sips.data} outline={of(sipsOutline, value)} error={sips.error} what="your SIPs">
        {({ items, total, any_bought: started }) => (
          <>
            {total === 0 && (
              <Empty
                icon={icon}
                title={
                  kind
                    ? `No SIP in a${kind === "ETF" ? "n" : ""} ${EXAMPLES[kind]} yet`
                    : "Set up a SIP once, and its purchases add themselves"
                }
                steps={[
                  `Press “Set up a SIP” and pick a ${kind ? EXAMPLES[kind] : "fund, stock or ETF"}, the amount and how often you invest.`,
                  "Check the list of purchase dates. Skip, move or correct any of them, or add one in between.",
                  "From then on, each purchase is added as soon as the price of that day is known.",
                ]}
              />
            )}
            {total > 0 && (
              <section className="card">
                <Title icon={icon}>{kind ? `SIPs in ${label === "ETFs" ? label : label.toLowerCase()}` : "Your SIPs"}</Title>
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
                    { label: "Actions", kind: "actions", cell: actions },
                  ]}
                />
                {sips.pager}
              </section>
            )}
            {started && <SipPerformance title="Worth against invested" valueName="Your SIPs" kind={kind} />}
            {started && (
              <HoldingLines title="Value of each SIP" load={(filter) => sipsApi.lines({ ...filter, kind })} name={`sips ${value}`} />
            )}
          </>
        )}
      </Handoff>
      {dialogs}
    </>
  );
}
