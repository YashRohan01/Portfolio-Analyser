import {
  ArrowLeftRight,
  CalendarSync,
  ChartCandlestick,
  CircleDot,
  CreditCard,
  FileText,
  HandCoins,
  History,
  type LucideIcon,
  PiggyBank,
  ReceiptIndianRupee,
  Repeat,
  Tags,
  Target,
  Undo2,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type About, type Activity, activityApi, type Area, MOST_AT_ONCE } from "../api/activity";
import { Page } from "../components/Layout";
import { usePages } from "../components/Pager";
import { Segments } from "../components/Segments";
import { Handoff } from "../components/Skeleton";
import { Table } from "../components/Table";
import { Button, Empty, ErrorNote, Title } from "../components/ui";
import { UndoDialog } from "../components/UndoDialog";
import { placeLink } from "../lib/activityPlace";
import { clockTime, dayOf, nearDate } from "../lib/format";
import { activityOutline, of } from "../lib/outlines";
import { useKept } from "../lib/place";
import { useSave } from "../lib/useSave";
import { useSelection } from "../lib/useSelection";

const AREAS = [
  { value: "ALL", label: "Everything" },
  { value: "INVESTMENTS", label: "Investments" },
  { value: "MONEY", label: "Money" },
] as const;

const ICONS: Record<About, LucideIcon> = {
  FUND: ArrowLeftRight,
  STOCK: ChartCandlestick,
  SIP: CalendarSync,
  ASSET: PiggyBank,
  LOAN: HandCoins,
  ACCOUNT: CreditCard,
  PAYMENT: ReceiptIndianRupee,
  RECURRING: Repeat,
  GOAL: Target,
  FAMILY: Users,
  CATEGORY: Tags,
  STATEMENT: FileText,
  UNDO: Undo2,
  OTHER: CircleDot,
};

export function ActivityPage() {
  const [area, setArea] = useKept<"ALL" | Area>("area", "ALL");
  const filter = area === "ALL" ? undefined : area;
  const page = usePages(["activity", area], (paging) => activityApi.list({ ...paging, area: filter }));
  const selection = useSelection(
    (page.data?.items ?? []).filter((item) => item.can_undo).map((item) => item.id),
    { acrossPages: true },
  );
  const [undoing, setUndoing] = useState(false);
  const putBack = useSave(activityApi.putBack, undefined, "Put back as it was");
  return (
    <Page title="Activity" lead="Everything you added, changed and deleted. Press one to see where it happened, or tick what you want to undo.">
      <Segments label="Which activity" options={AREAS} value={area} onChange={setArea} />
      <ErrorNote error={page.error ?? putBack.error} />
      <Handoff data={page.data} outline={of(activityOutline, area)} error={page.error} what="your activity">
        {({ items, total }) =>
          total === 0 ? (
            <Empty
              icon={History}
              title={area === "ALL" ? "What you do from now on is listed here" : "Nothing of this kind yet"}
              steps={[
                "Try things out: add a purchase, a SIP or an expense.",
                "Come back here and tick what you don't want to keep.",
                "Press “Undo”. What you had before stays as it was.",
              ]}
            />
          ) : (
            <section className="card">
              <div className="section-head">
                <Title icon={History}>History</Title>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={selection.all}
                    disabled={!items.some((item) => item.can_undo)}
                    onChange={selection.toggleAll}
                  />
                  Select all shown
                </label>
              </div>
              <UndoBar count={selection.selected.length} onUndo={() => setUndoing(true)} onClear={selection.clear} />
              <Table
                size="medium"
                rows={items}
                rowKey={(item) => item.id}
                rowClass={(item) => [item.undone_on ? "off" : "", selection.has(item.id) ? "chosen" : ""].join(" ")}
                columns={[
                  {
                    label: "Action",
                    bare: true,
                    cell: (item) => (
                      <What item={item} chosen={selection.has(item.id)} onToggle={(event) => selection.toggle(item.id, event)} />
                    ),
                  },
                  {
                    label: "When",
                    brief: "under",
                    cell: (item) => (
                      <span className="date-cell">
                        {nearDate(dayOf(item.on))}, {clockTime(item.on)}
                      </span>
                    ),
                  },
                  {
                    label: "Status",
                    brief: "value",
                    cell: (item) => <Status item={item} busy={putBack.isPending} onPutBack={() => putBack.mutate(item.id)} />,
                  },
                ]}
              />
              {page.pager}
            </section>
          )
        }
      </Handoff>
      {undoing && <UndoDialog ids={selection.selected} onClose={() => setUndoing(false)} onUndone={selection.clear} />}
    </Page>
  );
}

/** Always in place, so ticking a row moves nothing. */
function UndoBar({ count, onUndo, onClear }: { count: number; onUndo: () => void; onClear: () => void }) {
  const tooMany = count > MOST_AT_ONCE;
  return (
    <div className="bulk undo-bar" role="group" aria-label="Undo selected actions">
      <strong aria-live="polite">
        {tooMany
          ? `${count} selected. Untick ${count - MOST_AT_ONCE}, because ${MOST_AT_ONCE} can go at once`
          : count
            ? `${count} selected`
            : "Tick actions to undo them together"}
      </strong>
      <Button disabled={!count} onClick={onClear}>
        Clear
      </Button>
      <Button kind="primary" disabled={!count || tooMany} onClick={onUndo}>
        <Undo2 size={16} aria-hidden />
        {count ? `Undo ${count}` : "Undo"}
      </Button>
    </div>
  );
}

type WhatProps = { item: Activity; chosen: boolean; onToggle: (event: React.MouseEvent) => void };

function What({ item, chosen, onToggle }: WhatProps) {
  const Icon = ICONS[item.about];
  const text = (
    <>
      {item.title}
      {item.detail && <span className="sub">{item.detail}</span>}
    </>
  );
  return (
    <span className="activity">
      <span className="activity-tick">
        {item.can_undo && (
          <input
            type="checkbox"
            aria-label={`Select: ${item.title}, ${clockTime(item.on)}`}
            checked={chosen}
            onClick={onToggle}
            readOnly
          />
        )}
      </span>
      <Icon size={18} aria-hidden />
      {item.place ? <Link to={placeLink(item.place)}>{text}</Link> : <span>{text}</span>}
    </span>
  );
}

function Status({ item, busy, onPutBack }: { item: Activity; busy: boolean; onPutBack: () => void }) {
  if (item.can_put_back)
    return (
      <Button disabled={busy} aria-label={`Put back: ${item.detail}`} onClick={onPutBack}>
        Put back
      </Button>
    );
  if (item.about === "UNDO") return item.undone_on ? <span className="chip">Put back</span> : null;
  if (item.undone_on) return <span className="chip chip-wait">Undone</span>;
  return item.by_app ? <span className="chip">By Kosh</span> : null;
}
