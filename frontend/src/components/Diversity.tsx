import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Building2, ChartPie, CircleGauge, Copy, Factory, Layers, Scale, ThumbsDown, ThumbsUp, Waypoints } from "lucide-react";
import { type Diversity as Data, type DiversityFilter, type DiversityPart, portfolioApi } from "../api/portfolio";
import { type Comparison, isEmpty, onlyThese, toFilter } from "../lib/comparison";
import { rupees, share } from "../lib/format";
import { diversityCompaniesOutline, diversityOutline } from "../lib/outlines";
import { counted, shortFund } from "../lib/parts";
import { useKept } from "../lib/place";
import { useDebounced } from "../lib/useDebounced";
import { AddTransaction } from "./AddTransaction";
import { ShareBars } from "./Allocation";
import { ChooseThings } from "./ChooseThings";
import { Donut } from "./Donut";
import { monthName } from "./FundHoldings";
import { healthWord, ScoreRing } from "./Health";
import { InfoButton } from "./InfoButton";
import { Credit } from "./Insights";
import { WithLogo } from "./Logo";
import { usePages } from "./Pager";
import { Segments } from "./Segments";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { Figure } from "./Totals";
import { Empty, ErrorNote, Title } from "./ui";

const HOW_SCORE =
  "Each part below gets 0 to 100 points, and the score is their average. A part with a higher percentage counts more. " +
  "The parts about shares count less when less of the money is in shares.";
const HOW_OVERLAP =
  "How much of the money in the two is in the same companies. If one has 8% in a bank and the other 5%, 5% is the same. " +
  "Adding that up over all companies gives the overlap.";
const HOW_ONLY = "Of its money in shares, how much is in companies that none of the others hold. At 0%, everything in it is in another one too.";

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
          title="Pick what to compare"
          steps={[
            "Search above for something you own, or any other mutual fund.",
            "Add one or more to compare them with each other.",
            "Read here how much they overlap, which companies they share and how well they spread the money.",
          ]}
        />
      ) : (
        <Handoff data={data} outline={diversityOutline} error={error} what="the report">
          {(data) =>
            data.item_count ? (
              <Report data={data} filter={filter} onPair={(pair) => onChange(onlyThese(value, pair))} />
            ) : (
              <Empty icon={Waypoints} title="There is nothing to compare yet" action={<AddTransaction />}>
                <p>Add an investment, or search above for a fund you don't own, and this shows how well it spreads the money.</p>
              </Empty>
            )
          }
        </Handoff>
      )}
    </>
  );
}

type ReportProps = { data: Data; filter: DiversityFilter; onPair: (pair: { key: string; name: string }[]) => void };

function Report({ data, filter, onPair }: ReportProps) {
  const waiting = data.funds - data.funds_known;
  return (
    <>
      <Score data={data} />
      {data.company_count > 0 && <Figures data={data} />}
      {data.parts.length > 0 && (
        <div className="halves">
          <Findings icon={ThumbsUp} title="What spreads it well" none="No part reaches 60 points yet." parts={data.parts.filter((part) => part.is_good)} />
          <Findings icon={ThumbsDown} title="What holds it back" none="Every part has 60 points or more." parts={data.parts.filter((part) => !part.is_good)} />
        </div>
      )}
      {data.item_count > 1 && (
        <div className="halves">
          <Overlaps data={data} onPair={onPair} />
          <Each data={data} />
        </div>
      )}
      <div className="thirds">
        <Split icon={ChartPie} title="Kinds of investment" slices={data.kinds} ring />
        <Split icon={Layers} title="Company sizes" slices={data.sizes.map((slice) => ({ ...slice, name: SIZES[slice.name] ?? slice.name }))} ring />
        <Split icon={Factory} title="Largest industries" slices={data.industries} />
        <Split icon={Building2} title="Largest companies" slices={data.largest} />
      </div>
      {data.company_count > 0 && <Companies filter={filter} isAlone={data.item_count < 2} />}
      <p className="hint">
        {data.funds_known > 0 && data.month && (
          <>
            Fund holdings as of {monthName(data.month)}. <Credit name={data.credit} url={data.credit_url} />{" "}
          </>
        )}
        {waiting > 0 &&
          `The companies inside ${waiting} of ${counted(data.funds, "fund")} are not known yet, so ${waiting === 1 ? "it counts" : "they count"} only by kind.`}
      </p>
    </>
  );
}

const SIZES: Record<string, string> = { Large: "Large companies", Mid: "Mid-size companies", Small: "Small companies" };

function Score({ data }: { data: Data }) {
  return (
    <section className="card">
      <div className="with-info">
        <Title icon={CircleGauge}>Diversity score</Title>
        <InfoButton about="Diversity score">{HOW_SCORE}</InfoButton>
      </div>
      {data.score === null ? (
        <p className="hint">
          The score needs at least one stock, or a fund whose companies are known. {counted(data.item_count, "investment")} worth{" "}
          {rupees(data.amount)} {data.item_count === 1 ? "is" : "are"} counted here.
        </p>
      ) : (
        <div className="diversity-score">
          <div className="health">
            <ScoreRing score={data.score} />
            <p className="score-word">{healthWord(data.score)}</p>
            <p className="hint">
              {counted(data.item_count, "investment")}, {rupees(data.amount)}
            </p>
          </div>
          <ul className="bars">
            {data.parts.map((part) => (
              <li key={part.key}>
                <span className="bar-name with-info">
                  {part.name}
                  <InfoButton about={part.name}>{part.how}</InfoButton>
                </span>
                <span className="hint counts-for">counts for {share(Math.round(part.counts_for * 100) / 100)}</span>
                <span className="num">{part.score}</span>
                <span className="bar-track">
                  <i style={{ width: `${part.score}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="hint">The score is a rule of thumb, not advice.</p>
    </section>
  );
}

function Figures({ data }: { data: Data }) {
  const [top] = data.pairs;
  return (
    <dl className="stats">
      <Figure
        name="Companies"
        note={data.effective_companies !== null && `As well spread as ${Math.round(data.effective_companies)} equally large ones`}
      >
        {data.company_count.toLocaleString("en-IN")}
      </Figure>
      {data.item_count > 1 && (
        <>
          <Figure name="Held by two or more" note={data.shared_money !== null && `${share(data.shared_money)} of the money in shares`}>
            {counted(data.shared_count, "company", "companies")}
          </Figure>
          <Figure name="Highest overlap" note={top && `${counted(top.companies, "company", "companies")} in both`}>
            {top ? share(top.share) : "None"}
          </Figure>
        </>
      )}
      {data.largest[0] && (
        <Figure name="Largest company" note={data.largest[0].name}>
          {share(data.largest[0].share)}
        </Figure>
      )}
    </dl>
  );
}

function Findings({ icon, title, parts, none }: { icon: typeof ThumbsUp; title: string; parts: DiversityPart[]; none: string }) {
  return (
    <section className="card">
      <Title icon={icon}>{title}</Title>
      {parts.length ? (
        <ul className="findings">
          {parts.map((part) => (
            <li key={part.key}>
              <strong>{part.name}</strong>
              <p>{part.detail}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hint">{none}</p>
      )}
    </section>
  );
}

function Overlaps({ data, onPair }: Pick<ReportProps, "data" | "onPair">) {
  const canNarrow = data.item_count > 2;
  return (
    <section className="card">
      <div className="with-info">
        <Title icon={Copy}>Overlap, two by two</Title>
        <InfoButton about="Overlap">{HOW_OVERLAP}</InfoButton>
      </div>
      {data.pairs.length > 0 ? (
        <>
          <ul className="bars">
            {data.pairs.map(({ first, second, share: same, companies }) => (
              <li key={`${first.key} ${second.key}`}>
                <span className="bar-name">
                  {first.name} and {second.name}
                </span>
                <span />
                <span className="num">{share(same)}</span>
                <span className="bar-track">
                  <i style={{ width: `${same * 100}%` }} />
                </span>
                <span className="sub bar-note">
                  {counted(companies, "company", "companies")} in both{" "}
                  {canNarrow && (
                    <button type="button" className="text-button" onClick={() => onPair([first, second])}>
                      Compare only these two
                      <span className="visually-hidden">
                        : {first.name} and {second.name}
                      </span>
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
          {data.average_overlap !== null && data.pair_count > 1 && (
            <p className="hint">
              {share(data.average_overlap)} on average over all {data.pair_count.toLocaleString("en-IN")} pairs.
              {data.pair_count > data.pairs.length && ` These have the most in common.`}
            </p>
          )}
        </>
      ) : (
        <p className="hint">{data.pair_count ? "No company is in two of them." : "Needs two investments that hold shares."}</p>
      )}
    </section>
  );
}

function Each({ data }: { data: Data }) {
  return (
    <section className="card">
      <div className="with-info">
        <Title icon={Scale}>What each one adds</Title>
        <InfoButton about="Only in this one">{HOW_ONLY}</InfoButton>
      </div>
      <Table
        size="small"
        rows={data.items}
        rowKey={(item) => item.key}
        columns={[
          {
            label: "Name",
            bare: true,
            cell: (item) => (
              <WithLogo name={item.name}>
                {item.name}
                <span className="sub">
                  {[
                    !item.is_owned && "you don't own this",
                    item.is_known ? item.companies > 0 && counted(item.companies, "company", "companies") : "companies not known yet",
                  ]
                    .filter(Boolean)
                    .join(", ") || "no shares"}
                </span>
              </WithLogo>
            ),
          },
          {
            label: "Counted",
            kind: "number",
            cell: (item) => (
              <>
                {rupees(item.amount)}
                <span className="sub">{share(item.share)}</span>
              </>
            ),
          },
          { label: "Only in this one", kind: "number", cell: (item) => (item.only_here === null ? "–" : share(item.only_here)) },
        ]}
      />
      {data.item_count > data.items.length && (
        <p className="hint">
          The largest {data.items.length} of {data.item_count}.
        </p>
      )}
    </section>
  );
}

const HELD = [
  { value: "shared", label: "In two or more" },
  { value: "single", label: "In only one" },
] as const;

/** Which companies are the same in the things that are compared, and which are not. */
function Companies({ filter, isAlone }: { filter: DiversityFilter; isAlone: boolean }) {
  const [held, setHeld] = useKept<(typeof HELD)[number]["value"]>("held", "shared");
  const shared = held === "shared" && !isAlone;
  const list = usePages(["diversity-companies", { ...filter, shared }], (page) => portfolioApi.diversityCompanies({ ...filter, shared, ...page }));
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={Building2}>{isAlone ? "Companies inside" : "Same and different companies"}</Title>
        {!isAlone && <Segments label="Show companies" options={HELD} value={held} onChange={setHeld} />}
      </div>
      <ErrorNote error={list.error} />
      <Handoff data={list.data} outline={diversityCompaniesOutline} error={list.error}>
        {({ items, total }) =>
          total > 0 ? (
            <>
              <Table
                size="medium"
                rows={items.map((item, index) => ({ ...item, index }))}
                rowKey={(item) => item.isin ?? `${list.offset + item.index}`}
                columns={[
                  {
                    label: "Company",
                    bare: true,
                    cell: (item) => (
                      <WithLogo name={item.name} isin={item.isin}>
                        {item.name}
                        <span className="sub">{item.industry}</span>
                      </WithLogo>
                    ),
                  },
                  {
                    label: shared ? "Held by" : "Only in",
                    cell: (item) => (
                      <>
                        {item.holders.map(({ name, weight }) => `${shortFund(name)} (${share(weight)} of it)`).join(", ")}
                        {item.holder_count > item.holders.length && ` and ${item.holder_count - item.holders.length} more`}
                      </>
                    ),
                  },
                  { label: "In rupees", brief: "value", kind: "number", cell: (item) => rupees(item.amount) },
                  { label: "Of all the money", kind: "number", cell: (item) => share(item.share) },
                ]}
              />
              {list.pager}
            </>
          ) : (
            <p className="hint">{shared ? "No company is in two of them." : "Every company is in two or more of them."}</p>
          )
        }
      </Handoff>
    </section>
  );
}

function Split({ icon, title, slices, ring }: { icon: typeof ChartPie; title: string; slices: Data["kinds"]; ring?: boolean }) {
  if (!slices.length) return null;
  return (
    <section className="card">
      <Title icon={icon}>{title}</Title>
      {ring ? <Donut slices={slices} label={title} unit="counted" /> : <ShareBars slices={slices} amounts={false} />}
    </section>
  );
}
