import { ArrowDown, ArrowUp, TrendingUp } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Holding } from "../api/portfolio";
import { ASSET_NAMES, holdingLink } from "../lib/assets";
import { longDate, percent, price, rupees, share, signedRupees, tone, units } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { type Column, Table } from "./Table";
import { Button } from "./ui";

type SortKey = "name" | "invested" | "value" | "total_gain" | "yearly_return" | "share";
type Props = {
  holdings: Holding[];
  /** Adds units, latest price and yearly return. */
  detailed?: boolean;
  /** Shows a button that puts the holding on the graph. */
  onInspect?: (holding: Holding) => void;
  inspected?: string | null;
};

export const holdingKey = (item: Pick<Holding, "asset_type" | "ref">) => `${item.asset_type}:${item.ref}`;
const groupOf = (item: Holding) => (item.category ?? ASSET_NAMES[item.asset_type] ?? item.asset_type).replace(/^.*? Scheme - /, "");

export function sortHoldings(holdings: Holding[], key: SortKey, up: boolean): Holding[] {
  const order = (a: Holding, b: Holding) =>
    key === "name" ? a.name.localeCompare(b.name) : Number(a[key] ?? -Infinity) - Number(b[key] ?? -Infinity);
  return [...holdings].sort((a, b) => (up ? order(a, b) : order(b, a)));
}

export function HoldingsTable({ holdings, detailed, onInspect, inspected }: Props) {
  const [text, setText] = useState("");
  const [group, setGroup] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; up: boolean }>({ key: "value", up: false });

  const groups = [...new Set(holdings.map(groupOf))].sort();
  const words = useDebounced(text, 250).toLowerCase().split(/\s+/).filter(Boolean);
  const matching = holdings.filter(
    (item) => (!group || groupOf(item) === group) && words.every((word) => item.name.toLowerCase().includes(word)),
  );
  const shown = sortHoldings(matching, sort.key, sort.up);

  const sortable = (key: SortKey, label: string): Pick<Column<Holding>, "label" | "head" | "sorted"> => {
    const active = sort.key === key;
    const Arrow = sort.up ? ArrowUp : ArrowDown;
    return {
      label,
      sorted: active ? (sort.up ? "ascending" : "descending") : undefined,
      head: (
        <button type="button" className="sort" onClick={() => setSort({ key, up: active ? !sort.up : key === "name" })}>
          {label}
          {active && <Arrow size={12} aria-hidden />}
        </button>
      ),
    };
  };

  return (
    <>
      <div className="section-head">
        <div>
          <h2>Holdings</h2>
          <span className="hint">
            {shown.length === holdings.length ? holdings.length : `${shown.length} of ${holdings.length}`}{" "}
            {holdings.length === 1 ? "investment" : "investments"}
          </span>
        </div>
        <div className="toolbar">
          <input
            type="search"
            aria-label="Filter by name"
            placeholder="Filter by name"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {groups.length > 1 && (
            <select aria-label="Category" value={group} onChange={(event) => setGroup(event.target.value)}>
              <option value="">All categories</option>
              {groups.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      <Table
        size={detailed ? "large" : "medium"}
        rows={shown}
        rowKey={holdingKey}
        rowClass={(item) => (inspected === holdingKey(item) ? "chosen" : "")}
        columns={[
          {
            ...sortable("name", "Name"),
            cell: (item) => {
              const link = holdingLink(item.asset_type, item.ref);
              return (
                <>
                  {link ? <Link to={link}>{item.name}</Link> : item.name}
                  <span className="sub">
                    {groupOf(item)}
                    {!item.is_open && ", fully sold"}
                  </span>
                </>
              );
            },
            bare: true,
          },
          detailed && { label: "Units", cell: (item) => units(item.units), kind: "code" },
          detailed && {
            label: "Latest price",
            cell: (item) => (
              <>
                {price(item.price)}
                <span className="sub">{item.price_date && longDate(item.price_date)}</span>
              </>
            ),
            kind: "code",
          },
          { ...sortable("invested", "Invested"), cell: (item) => rupees(item.invested), kind: "number" },
          { ...sortable("value", "Worth"), cell: (item) => rupees(item.value), kind: "number" },
          {
            ...sortable("total_gain", "Gain"),
            cell: (item) => (
              <>
                {signedRupees(item.total_gain)}
                <span className={`sub ${tone(item.total_gain)}`}>{percent(item.gain_ratio)}</span>
              </>
            ),
            kind: "number",
            tone: (item) => tone(item.total_gain),
          },
          detailed && { ...sortable("yearly_return", "Yearly"), cell: (item) => percent(item.yearly_return), kind: "number" },
          { ...sortable("share", "Share"), cell: (item) => share(item.share), kind: "number" },
          onInspect && {
            label: "Graph",
            kind: "actions",
            cell: (item) => (
              <Button kind="quiet" onClick={() => onInspect(item)} aria-label={`Show ${item.name} on the graph`}>
                <TrendingUp size={14} aria-hidden />
                Graph
              </Button>
            ),
          },
        ]}
      />
      {!shown.length && <p className="hint">Nothing matches that filter.</p>}
    </>
  );
}
