import { ArrowDown, ArrowUp, Layers } from "lucide-react";
import { Link } from "react-router-dom";
import { type AssetType, type Holding, type HoldingFilter, type HoldingPage, type HoldingSort, portfolioApi } from "../api/portfolio";
import { ASSET_NAMES, holdingLink, MUTUAL_FUND } from "../lib/assets";
import { decimal, longDate, percent, price, rupees, share, signedRupees, tone, units } from "../lib/format";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { Sparkline } from "./Sparkline";
import { holdingsOutline, of } from "../lib/outlines";
import { Handoff, Unknown, useKnown } from "./Skeleton";
import { type Column, Table } from "./Table";
import { Choose } from "./Choose";
import { Traded } from "./Traded";
import { useHoldingActions } from "./HoldingActions";
import { Button, ErrorNote, Field, Title } from "./ui";

type Props = {
  /** Only one kind of investment. */
  assetType?: AssetType;
  /** Adds units, latest price, yearly return and a small graph. */
  detailed?: boolean;
  /** Another source for the list, with a name that tells its data apart. */
  load?: (filter: HoldingFilter) => Promise<HoldingPage>;
  name?: unknown;
  /** Without the choice of a category, where the page has one of its own. */
  chosenAbove?: boolean;
  /** Adds who holds it. What others hold can't be changed. */
  holders?: boolean;
  title?: string;
  /** Where a page shows several lists in turn, each remembers its own filter and order under this name. */
  remember?: string;
};

export const holdingKey = (item: Pick<Holding, "asset_type" | "ref" | "key">) => item.key ?? `${item.asset_type}:${item.ref}`;

/** Who has how much of a holding. With one holder, the worth beside it already says the amount. */
export function Holders({ item }: { item: Holding }) {
  const { holders = [] } = item;
  if (holders.length < 2) return holders[0]?.name;
  return (
    <ul className="holders">
      {holders.map((holder) => (
        <li key={holder.member_id}>
          {holder.name} <span className="soft">{rupees(holder.value)}</span>
        </li>
      ))}
    </ul>
  );
}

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

export function HoldingsTable({
  assetType,
  detailed,
  load = portfolioApi.holdings,
  name,
  chosenAbove,
  holders,
  title = "Holdings",
  remember = "",
}: Props) {
  const [text, setText] = useKept(`${remember}filter`, "");
  const [category, setCategory] = useKept(`${remember}category`, "");
  const [sort, setSort] = useKept<{ key: HoldingSort; up: boolean }>(`${remember}sort`, { key: "value", up: false });
  const filter = { asset_type: assetType, q: useDebounced(text.trim()), category, sort: sort.key, ascending: sort.up };
  const holdings = usePages(["holdings", filter, name], (page) => load({ ...filter, ...page }));
  const { actions, dialogs } = useHoldingActions();
  const outline = of(holdingsOutline, assetType, name);
  const { total, held, categories } = useKnown(holdings.data, outline);

  // What was bought and sold takes more room in the table
  const brackets = detailed && assetType === MUTUAL_FUND;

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
          <Title icon={Layers}>{title}</Title>
          <span className="hint">
            <Unknown waiting={!holdings.data}>
              {total === held ? held : `${total} of ${held}`} {held === 1 ? "investment" : "investments"}
            </Unknown>
          </span>
        </div>
        <div className="toolbar">
          <Field label="Filter by name">
            {(field) => (
              <input {...field} placeholder="e.g. flexi cap" type="search" value={text} onChange={(event) => setText(event.target.value)} />
            )}
          </Field>
          {!chosenAbove && categories.length > 1 && (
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
      {dialogs}
      <Handoff data={holdings.data} outline={outline} error={holdings.error}>
        {({ items }) => (
          <>
            {" "}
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
                holders && { label: "Held by", cell: (item) => <Holders item={item} /> },
                detailed && {
                  label: "Units",
                  cell: (item) => (
                    <>
                      {units(item.units)}
                      {brackets && <Traded item={item} what="units" />}
                    </>
                  ),
                  kind: "code",
                },
                detailed && {
                  label: "Latest price",
                  spare: brackets && "next",
                  cell: (item) => (
                    <>
                      {item.asset_type === "MUTUAL_FUND" ? price(item.price) : decimal(item.price)}
                      <span className="sub">{item.price_date && longDate(item.price_date)}</span>
                    </>
                  ),
                  kind: "code",
                },
                {
                  ...sortable("invested", "Invested"),
                  cell: (item) => (
                    <>
                      {rupees(item.invested)}
                      {brackets && <Traded item={item} what="money" />}
                    </>
                  ),
                  kind: "number",
                },
                { ...sortable("value", "Worth"), brief: "value", cell: (item) => rupees(item.value), kind: "number" },
                detailed && { label: "Gain, 1 year", spare: brackets && "first", cell: (item) => <Sparkline values={item.trend} /> },
                {
                  ...sortable("total_gain", "Gain"),
                  brief: "under",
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
                !holders && { label: "Actions", kind: "actions", cell: actions },
              ]}
            />
            {holdings.pager}
            {brackets && (
              <p className="hint">
                Invested is what the units you still hold cost. Gain counts the units you sold too: it is the worth plus what you sold for,
                less what you bought for.
              </p>
            )}
          </>
        )}
      </Handoff>
      {holdings.data && !total && (
        <div className="stack">
          <p>
            None of {holders ? "the" : "your"} {held} investments matches {text.trim() ? `“${text.trim()}”` : "this"}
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
    </>
  );
}
