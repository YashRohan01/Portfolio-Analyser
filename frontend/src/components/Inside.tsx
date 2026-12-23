import { List } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { type InsideGroup, type Inside as Item, type OwnerFund, portfolioApi } from "../api/portfolio";
import { rupees, share, units } from "../lib/format";
import { counted } from "../lib/parts";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { monthName } from "./FundHoldings";
import { Credit } from "./Insights";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { Segments } from "./Segments";
import { insideOutline, of, ownersOutline } from "../lib/outlines";
import { Handoff, Unknown, useKnown } from "./Skeleton";
import { Table } from "./Table";
import { Choose } from "./Choose";
import { Button, Dialog, ErrorNote, Field, Title } from "./ui";

const GROUPS = [
  { value: "equity", label: "Stocks" },
  { value: "debt", label: "Bonds and deposits" },
  { value: "other", label: "Everything else" },
] as const satisfies readonly { value: InsideGroup; label: string }[];

const SIZES = [
  { value: "", label: "All sizes" },
  { value: "Large", label: "Large" },
  { value: "Mid", label: "Mid-size" },
  { value: "Small", label: "Small" },
  { value: "Other", label: "Not classed" },
];

const through = (item: Item) =>
  [item.direct && "directly", item.funds > 0 && `through ${counted(item.funds, "fund")}`].filter(Boolean).join(" and ") || "directly";

/** Every share, bond and other thing, whether it was bought directly or sits inside a fund. */
export function Inside() {
  const [group, setGroup] = useKept<InsideGroup>("inside-group", "equity");
  const [size, setSize] = useKept("inside-size", "");
  const [text, setText] = useKept("inside-text", "");
  const [open, setOpen] = useState<Item | null>(null);
  const filter = { group, q: useDebounced(text.trim()), size: group === "equity" ? size : "" };
  const list = usePages(["inside", filter], (page) => portfolioApi.inside({ ...filter, ...page }));
  const outline = of(insideOutline, group);
  const { total, held } = useKnown(list.data, outline);
  return (
    <section className="card">
      <div className="section-head">
        <div>
          <Title icon={List}>Everything you own</Title>
          <span className="hint">
            <Unknown waiting={!list.data}>{total === held ? held : `${total} of ${held}`}</Unknown>, largest first
          </span>
        </div>
        <div className="toolbar">
          <Field label="Search by name or industry">
            {(field) => (
              <input
                {...field}
                placeholder="e.g. HDFC or banks"
                type="search"
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            )}
          </Field>
          {group === "equity" && (
            <Field label="Company size">{(field) => <Choose {...field} value={size} choices={SIZES} onChange={setSize} />}</Field>
          )}
        </div>
      </div>
      <Segments label="Show" options={GROUPS} value={group} onChange={setGroup} />
      <ErrorNote error={list.error} />
      <Handoff data={list.data} outline={outline} error={list.error}>
        {({ items, total }) =>
          total > 0 && (
            <>
              <Table
                size="medium"
                rows={items.map((item, index) => ({ ...item, index }))}
                rowKey={(item) => item.isin ?? `${list.offset + item.index}`}
                columns={[
                  {
                    label: "Name",
                    bare: true,
                    cell: (item) => (
                      <WithLogo name={item.name} isin={item.isin}>
                        {item.isin ? (
                          <button type="button" className="text-button plain" aria-haspopup="dialog" onClick={() => setOpen(item)}>
                            {item.name}
                          </button>
                        ) : (
                          item.name
                        )}
                        <span className="sub">{item.detail}</span>
                      </WithLogo>
                    ),
                  },
                  group === "equity" && {
                    label: "Size",
                    brief: "under",
                    cell: (item) => SIZES.find((size) => size.value === item.size)?.label ?? "–",
                  },
                  { label: "You own it", cell: through },
                  { label: "Worth", brief: "value", kind: "number", cell: (item) => rupees(item.value) },
                  { label: "Share of your money", kind: "number", cell: (item) => share(item.share) },
                ]}
              />
              {list.pager}
            </>
          )
        }
      </Handoff>
      {list.data && !total && (
        <div className="stack">
          <p>
            {held
              ? `None of the ${held} matches. Try fewer letters or another size.`
              : "Nothing here yet. Add a fund, stock or deposit and it is divided into its parts."}
          </p>
          {held > 0 && (
            <div>
              <Button
                onClick={() => {
                  setText("");
                  setSize("");
                }}
              >
                Clear the filter
              </Button>
            </div>
          )}
        </div>
      )}
      {open && <Owners item={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Which funds hold one share or bond: the user's own first, then every fund we know. */
function Owners({ item, onClose }: { item: Item; onClose: () => void }) {
  const isin = item.isin!;
  const owners = usePages(["owners", isin], (page) => portfolioApi.owners(isin, page), { staleTime: 600_000 });
  return (
    <Dialog title={item.name} onClose={onClose} steady side>
      <p>
        You have <b>{rupees(item.value)}</b> in it, {share(item.share)} of your money.{" "}
        {item.symbol && <Link to={`/stocks/${encodeURIComponent(item.symbol)}`}>Open its page</Link>}
      </p>
      <ErrorNote error={owners.error} />
      <Handoff data={owners.data} outline={of(ownersOutline, isin)} error={owners.error} what="the funds">
        {(data) => (
          <>
            {data.mine.length > 0 && (
              <div className="stack">
                <h3>Your funds that hold it</h3>
                <FundTable funds={data.mine} mine />
              </div>
            )}
            <div className="stack">
              <h3>All funds that hold it, highest share first</h3>
              <p className="hint">
                {data.total} of the {data.funds_checked} funds whose holdings are known so far. More are added in each daily update.
              </p>
              {data.total > 0 && <FundTable funds={data.items} />}
            </div>
            {owners.pager}
            <p className="hint">
              <Credit name={data.credit} url={data.credit_url} />
            </p>
          </>
        )}
      </Handoff>
    </Dialog>
  );
}

function FundTable({ funds, mine }: { funds: OwnerFund[]; mine?: boolean }) {
  return (
    <Table
      size="small"
      rows={funds}
      rowKey={(fund) => fund.scheme_code}
      columns={[
        {
          label: "Fund",
          bare: true,
          cell: (fund) => (
            <WithLogo name={fund.name}>
              <Link to={`/funds/${fund.scheme_code}`}>{fund.name}</Link>
              <span className="sub">
                {monthName(fund.month)}
                {!mine && fund.yours !== null && ", you own this fund"}
              </span>
            </WithLogo>
          ),
        },
        mine && { label: "Your part", kind: "number", cell: (fund) => rupees(fund.yours) },
        { label: "Share of the fund", kind: "number", cell: (fund) => `${units(fund.weight)}%` },
      ]}
    />
  );
}
