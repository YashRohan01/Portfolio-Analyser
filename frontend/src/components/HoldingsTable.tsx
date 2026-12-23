import { ArrowDown, ArrowUp, Layers } from "lucide-react";
import { Link } from "react-router-dom";
import { type AssetType, type Holding, type HoldingSort, portfolioApi } from "../api/portfolio";
import { ASSET_NAMES, holdingLink } from "../lib/assets";
import { decimal, longDate, percent, price, rupees, share, signedRupees, tone, units } from "../lib/format";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { Sparkline } from "./Sparkline";
import { Bone } from "./Skeleton";
import { type Column, Table } from "./Table";
import { Choose } from "./Choose";
import { Button, ErrorNote, Field, Title } from "./ui";

type Props = {
  /** Only one kind of investment. */
  assetType?: AssetType;
  /** Adds units, latest price, yearly return and a small graph. */
  detailed?: boolean;
};

export const holdingKey = (item: Pick<Holding, "asset_type" | "ref">) => `${item.asset_type}:${item.ref}`;

/** The name with a link to its page, and below it what kind of thing it is. */
export function HoldingName({ item }: { item: Holding }) {
  const link = holdingLink(item.asset_type, item.ref);
  return (
    <WithLogo name={item.issuer ?? item.name}>
      {link ? <Link to={link}>{item.name}</Link> : item.name}
      <span className="sub">
        {item.category ?? ASSET_NAMES[item.asset_type] ?? item.asset_type}
        {!item.is_open && ", fully sold"}
      </span>
    </WithLogo>
  );
}

export function HoldingsTable({ assetType, detailed }: Props) {
  const [text, setText] = useKept("filter", "");
  const [category, setCategory] = useKept("category", "");
  const [sort, setSort] = useKept<{ key: HoldingSort; up: boolean }>("sort", { key: "value", up: false });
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
          <Title icon={Layers}>Holdings</Title>
          <span className="hint">
            {total === held ? held : `${total} of ${held}`} {held === 1 ? "investment" : "investments"}
          </span>
        </div>
        <div className="toolbar">
          <Field label="Filter by name">
            {(field) => (
              <input {...field} placeholder="e.g. flexi cap" type="search" value={text} onChange={(event) => setText(event.target.value)} />
            )}
          </Field>
          {categories.length > 1 && (
            <Field label="Category">
              {(field) => (
                <Choose
                  {...field}
                  value={category}
                  choices={[{ value: "", label: "All categories" }, ...categories.map((name) => ({ value: name, label: name }))]}
                  onChange={setCategory}
                />
              )}
            </Field>
          )}
        </div>
      </div>
      <Table
        size={detailed ? "large" : "medium"}
        rows={items}
        rowKey={holdingKey}
        columns={[
          {
            ...sortable("name", "Name"),
            cell: (item) => <HoldingName item={item} />,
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
          detailed && { label: "Gain, 1 year", cell: (item) => <Sparkline values={item.trend} /> },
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
        ]}
      />
      {holdings.data && !total && (
        <div className="stack">
          <p>
            None of your {held} investments matches {text.trim() ? `“${text.trim()}”` : "this"}
            {category && ` in ${category}`}. Try fewer letters or another category.
          </p>
          <div>
            <Button
              onClick={() => {
                setText("");
                setCategory("");
              }}
            >
              Clear the filter
            </Button>
          </div>
        </div>
      )}
      <ErrorNote error={holdings.error} />
      {holdings.isPending && <Bone height={16} />}
      {holdings.pager}
    </>
  );
}
