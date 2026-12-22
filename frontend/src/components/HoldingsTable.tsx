import { ArrowDown, ArrowUp, TrendingUp } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type AssetType, type Holding, type HoldingSort, portfolioApi } from "../api/portfolio";
import { ASSET_NAMES, holdingLink } from "../lib/assets";
import { decimal, longDate, percent, price, rupees, share, signedRupees, tone, units } from "../lib/format";
import { useDebounced } from "../lib/useDebounced";
import { usePages } from "./Pager";
import { Bone } from "./Skeleton";
import { type Column, Table } from "./Table";
import { Button, ErrorNote } from "./ui";

type Props = {
  /** Only one kind of investment. */
  assetType?: AssetType;
  /** Adds units, latest price and yearly return. */
  detailed?: boolean;
  /** Shows a button that puts the holding on the graph. */
  onInspect?: (holding: Holding) => void;
  inspected?: string | null;
};

export const holdingKey = (item: Pick<Holding, "asset_type" | "ref">) => `${item.asset_type}:${item.ref}`;

export function HoldingsTable({ assetType, detailed, onInspect, inspected }: Props) {
  const [text, setText] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<{ key: HoldingSort; up: boolean }>({ key: "value", up: false });
  const filter = { asset_type: assetType, q: useDebounced(text.trim()), category, sort: sort.key, ascending: sort.up };
  const holdings = usePages(["holdings", filter], (page) => portfolioApi.holdings({ ...filter, ...page }));
  const { total = 0, held = 0, categories = [], items = [] } = holdings.data ?? {};

  const sortable = (key: HoldingSort, label: string): Pick<Column<Holding>, "label" | "head" | "sorted"> => {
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
            {total === held ? held : `${total} of ${held}`} {held === 1 ? "investment" : "investments"}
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
          {categories.length > 1 && (
            <select aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">All categories</option>
              {categories.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      <Table
        size={detailed ? "large" : "medium"}
        rows={items}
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
                    {item.category ?? ASSET_NAMES[item.asset_type] ?? item.asset_type}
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
                {item.asset_type === "MUTUAL_FUND" ? price(item.price) : decimal(item.price)}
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
      {holdings.data && !total && <p className="hint">Nothing matches that filter.</p>}
      <ErrorNote error={holdings.error} />
      {holdings.isPending && <Bone height={16} />}
      {holdings.pager}
    </>
  );
}
