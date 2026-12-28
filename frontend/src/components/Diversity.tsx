import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ArrowDown, Building2, CircleGauge, Copy, Waypoints } from "lucide-react";
import { useState } from "react";
import { type Diversity as Data, type DiversityCompany, type DiversityFilter, portfolioApi } from "../api/portfolio";
import { type Comparison, isEmpty, onlyThese, toFilter } from "../lib/comparison";
import { rupees, share } from "../lib/format";
import { diversityCompaniesOutline, diversityOutline, of } from "../lib/outlines";
import { counted, shortFund } from "../lib/parts";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { AddTransaction } from "./AddTransaction";
import { ChooseThings } from "./ChooseThings";
import { monthName } from "./FundHoldings";
import { healthWord, ScoreRing } from "./Health";
import { InfoButton } from "./InfoButton";
import { Credit } from "./Insights";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { Segments } from "./Segments";
import { Handoff } from "./Skeleton";
import { type Column, Table } from "./Table";
import { Dialog, Empty, ErrorNote, Title } from "./ui";

const HOW_SCORE = "The average of the points below. Parts with a higher percentage count more. Fewer stocks in your money make the stock parts count less.";
const HOW_PAIR = "How much of two funds is in the same stocks. If one has 8% in HDFC Bank and the other 5%, they overlap by 5%. Added up over all stocks.";
const HOW_STOCK =
  "How much of a stock is the same in two funds: 8% in one and 5% in the other is 5%. With more than two funds, it is the average of all pairs.";

type Props = { value: Comparison; onChange: (next: Comparison) => void };

/** How well any mix of investments spreads the money: a score, and everything that explains it. */
export function Diversity({ value, onChange }: Props) {
  // As text, because a new object each time would never settle
  const settled = useDebounced(JSON.stringify(value.things));
  const filter = toFilter({ ...value, things: JSON.parse(settled) });
  const nothing = isEmpty(filter);
  const { data, error } = useQuery({
    queryKey: ["diversity", filter],
    queryFn: () => portfolioApi.diversity(filter),
    placeholderData: keepPreviousData,
    enabled: !nothing,
  });
  return (
    <>
      <ChooseThings value={value} onChange={onChange} />
      <ErrorNote error={error} />
      {nothing ? (
        <Empty
          icon={Waypoints}
          title="Pick your investments"
          steps={[
            "Search above for something you own, or any mutual fund.",
            "Add two or more.",
            "See their stocks and how much they overlap.",
          ]}
        />
      ) : (
        <Handoff data={data} outline={diversityOutline} error={error} what="the report">
          {(data) =>
            data.item_count ? (
              <Report data={data} filter={filter} pairOf={(pair) => toFilter({ ...onlyThese(value, pair), equally: false })} />
            ) : (
              <Empty icon={Waypoints} title="Nothing here yet" action={<AddTransaction />}>
                <p>Add an investment, or search above for a fund you don't own, and see the stocks in it.</p>
              </Empty>
            )
          }
        </Handoff>
      )}
    </>
  );
}

type Pair = Data["pairs"][number];
type ReportProps = { data: Data; filter: DiversityFilter; pairOf: (pair: Pair["first"][]) => DiversityFilter };

function Report({ data, filter, pairOf }: ReportProps) {
  const waiting = data.funds - data.funds_known;
  const isAlone = data.item_count < 2;
  return (
    <>
      {data.company_count > 0 && <Stocks data={data} filter={filter} />}
      <div className={isAlone ? "column" : "halves"}>
        {!isAlone && <Overlaps data={data} pairOf={pairOf} />}
        <Score data={data} />
      </div>
      <p className="hint">
        {data.funds_known > 0 && data.month && (
          <>
            Fund holdings as of {monthName(data.month)}. <Credit name={data.credit} url={data.credit_url} />{" "}
          </>
        )}
        {waiting > 0 && `The stocks in ${waiting} of ${counted(data.funds, "fund")} are not known yet, so they are missing here.`}
      </p>
    </>
  );
}

function Score({ data }: { data: Data }) {
  return (
    <section className="card">
      <div className="with-info">
        <Title icon={CircleGauge}>Diversity score</Title>
        <InfoButton about="Diversity score">{HOW_SCORE}</InfoButton>
      </div>
      {data.score === null ? (
        <p className="hint">Add at least one stock, or a fund that holds stocks, to get a score.</p>
      ) : (
        <>
          <div className="health">
            <ScoreRing score={data.score} />
            <p className="score-word">{healthWord(data.score)}</p>
          </div>
          <ul className="bars">
            {data.parts.map((part) => (
              <li key={part.key}>
                <span className="bar-name with-info">
                  {part.name}
                  <InfoButton about={part.name}>{`${part.how} Counts for ${share(Math.round(part.counts_for * 100) / 100)} of the score.`}</InfoButton>
                </span>
                <span className={part.is_good ? "chip chip-good" : "chip chip-wait"}>{part.is_good ? "Good" : "Weak"}</span>
                <span className="num">{part.score}</span>
                <span className="bar-track">
                  <i style={{ width: `${part.score}%` }} />
                </span>
                <span className="sub bar-note">{part.detail}</span>
              </li>
            ))}
          </ul>
          <p className="hint">A rule of thumb, not advice.</p>
        </>
      )}
    </section>
  );
}

/** Every two funds. Each opens the stocks that both hold. */
function Overlaps({ data, pairOf }: Pick<ReportProps, "data" | "pairOf">) {
  const [open, setOpen] = useState<Pair | null>(null);
  return (
    <section className="card">
      <div className="with-info">
        <Title icon={Copy}>Overlap between funds</Title>
        <InfoButton about="Overlap between funds">{HOW_PAIR}</InfoButton>
      </div>
      {data.pairs.length > 0 ? (
        <>
          <ul className="bars">
            {data.pairs.map((pair) => {
              const names = `${shortFund(pair.first.name)} and ${shortFund(pair.second.name)}`;
              return (
                <li key={`${pair.first.key} ${pair.second.key}`}>
                  <span className="bar-name">{names}</span>
                  <span />
                  <span className="num">{share(pair.share)}</span>
                  <span className="bar-track">
                    <i style={{ width: `${pair.share * 100}%` }} />
                  </span>
                  <span className="sub bar-note">
                    <button type="button" className="text-button" aria-haspopup="dialog" onClick={() => setOpen(pair)}>
                      See {counted(pair.companies, "shared stock")}
                      <span className="visually-hidden"> of {names}</span>
                    </button>
                  </span>
                </li>
              );
            })}
          </ul>
          {data.pair_count > data.pairs.length && <p className="hint">The highest {data.pairs.length} of {data.pair_count} pairs.</p>}
        </>
      ) : (
        <p className="hint">{data.pair_count ? "No stock is in two of them." : "Add two investments that hold stocks."}</p>
      )}
      {open && <SharedStocks pair={open} filter={pairOf([open.first, open.second])} onClose={() => setOpen(null)} />}
    </section>
  );
}

type Row = DiversityCompany & { index: number };
const rowsOf = (items: DiversityCompany[]): Row[] => items.map((item, index) => ({ ...item, index }));

const STOCK: Column<Row> = {
  label: "Stock",
  bare: true,
  cell: (item) => (
    <WithLogo name={item.name} isin={item.isin}>
      {item.name}
      <span className="sub">{item.industry}</span>
    </WithLogo>
  ),
};

const weightIn = (item: DiversityCompany, key: string) => item.holders.find((holder) => holder.key === key)?.weight;

/** How much of one fund is in the stock. */
const inFund = ({ key, name }: Pair["first"]): Column<Row> => ({
  label: `In ${shortFund(name)}`,
  kind: "number",
  cell: (item) => {
    const weight = weightIn(item, key);
    return weight === undefined ? "–" : share(weight);
  },
});

function SharedStocks({ pair, filter, onClose }: { pair: Pair; filter: DiversityFilter; onClose: () => void }) {
  const wanted = { ...filter, held: "shared", sort: "overlap" } as const;
  const list = usePages(["diversity-pair", wanted], (page) => portfolioApi.diversityCompanies({ ...wanted, ...page }));
  const [first, second] = [pair.first, pair.second].map(({ key, name }) => ({ key, name: shortFund(name) }));
  return (
    <Dialog title="Shared stocks" onClose={onClose} steady side>
      <div className="column">
        <p>
          {first.name} and {second.name} overlap by <b>{share(pair.share)}</b>. These stocks make it up:
        </p>
        <ErrorNote error={list.error} />
        <Handoff data={list.data} outline={of(diversityCompaniesOutline, "pair")} error={list.error} what="the shared stocks">
          {({ items }) => (
            <>
              <ul className="bars">
                {items.map((item, index) => (
                  <li key={item.isin ?? `${list.offset + index}`}>
                    <span className="bar-name">{item.name}</span>
                    <span />
                    <b className="num">{share(item.overlap)}</b>
                    <span className="bar-track">
                      <i style={{ width: `${(item.overlap / pair.share) * 100}%` }} />
                    </span>
                    <span className="sub bar-note">
                      {[first, second].map(({ key, name }) => `${name} ${share(weightIn(item, key) ?? 0)}`).join(", ")}
                    </span>
                  </li>
                ))}
              </ul>
              {list.pager}
            </>
          )}
        </Handoff>
      </div>
    </Dialog>
  );
}

const STOCKS_SHOWN = 10; // so the overlap below is close
const HELD = [
  { value: "all", label: "All" },
  { value: "shared", label: "In 2 or more" },
  { value: "single", label: "In only 1" },
] as const;

/** Every stock in what was chosen, the largest value first. */
function Stocks({ data, filter }: Pick<ReportProps, "data" | "filter">) {
  const [held, setHeld] = useKept<(typeof HELD)[number]["value"]>("held", "all");
  const [sort, setSort] = useKept<"amount" | "overlap">("stock-sort", "amount");
  const isAlone = data.item_count < 2;
  const wanted = { ...filter, held: isAlone ? "all" : held, sort: isAlone ? "amount" : sort } as const;
  const list = usePages(["diversity-companies", wanted], (page) => portfolioApi.diversityCompanies({ ...wanted, ...page }), { size: STOCKS_SHOWN });
  const sortable = (key: typeof sort, label: string): Pick<Column<Row>, "label" | "head" | "sorted"> => ({
    label,
    sorted: wanted.sort === key ? "descending" : undefined,
    head: isAlone ? undefined : (
      <button type="button" className="sort" onClick={() => setSort(key)}>
        {label}
        {wanted.sort === key && <ArrowDown size={12} aria-hidden />}
      </button>
    ),
  });
  const two = data.item_count === 2 ? data.items : null;
  return (
    <section className="card">
      <div className="section-head">
        <div>
          <div className="with-info">
            <Title icon={Building2}>Stocks</Title>
            {!isAlone && <InfoButton about="Overlap of a stock">{HOW_STOCK}</InfoButton>}
          </div>
          <span className="hint">
            {data.company_count.toLocaleString("en-IN")} in all
            {!isAlone && `, ${data.shared_count.toLocaleString("en-IN")} in 2 or more`}
          </span>
        </div>
        {!isAlone && <Segments label="Show stocks" options={HELD} value={held} onChange={setHeld} />}
      </div>
      <ErrorNote error={list.error} />
      <Handoff data={list.data} outline={diversityCompaniesOutline} error={list.error}>
        {({ items, total }) =>
          total > 0 ? (
            <>
              <Table
                size="medium"
                rows={rowsOf(items)}
                rowKey={(item) => item.isin ?? `${list.offset + item.index}`}
                columns={[
                  STOCK,
                  {
                    ...sortable("amount", "Value"),
                    brief: "value",
                    kind: "number",
                    cell: (item) => (
                      <>
                        {rupees(item.amount)}
                        <span className="sub">{share(item.share)}</span>
                      </>
                    ),
                  },
                  ...(two
                    ? two.map(inFund)
                    : [
                        !isAlone && {
                          label: "Held by",
                          cell: (item: Row) => (
                            <>
                              {item.holders.map(({ name, weight }) => `${shortFund(name)} ${share(weight)}`).join(", ")}
                              {item.holder_count > item.holders.length && ` and ${item.holder_count - item.holders.length} more`}
                            </>
                          ),
                        },
                      ]),
                  !isAlone && {
                    ...sortable("overlap", "Overlap"),
                    kind: "number",
                    cell: (item) => (item.holder_count > 1 ? share(item.overlap) : "–"),
                  },
                ]}
              />
              {list.pager}
            </>
          ) : (
            <p className="hint">{held === "shared" ? "No stock is in two of them." : "Every stock is in two or more of them."}</p>
          )
        }
      </Handoff>
    </section>
  );
}
