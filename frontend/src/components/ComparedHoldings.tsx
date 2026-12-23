import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { portfolioApi } from "../api/portfolio";
import { percent, rupees, signedRupees, tone } from "../lib/format";
import { comparedOutline } from "../lib/outlines";
import { useKept } from "../lib/place";
import { Dot } from "./AccountCards";
import { LineChart, type Row, type Series } from "./LineChart";
import { Segments } from "./Segments";
import { Handoff } from "./Skeleton";
import { Table } from "./Table";
import { ErrorNote } from "./ui";

/** As many as there are colours that are easy to tell apart. */
export const MOST_COMPARED = 8;

const VIEWS = [
  { value: "gain", label: "Gain in %" },
  { value: "value", label: "Worth in ₹" },
] as const;
type View = (typeof VIEWS)[number]["value"];

type Props = {
  /** Such as MUTUAL_FUND:122639. */
  holdings: string[];
  period: { since?: string; until?: string };
};

const colorAt = (index: number) => `var(--series-${index + 1})`;

/** Several holdings in one graph. In percent, a small one can be compared with a large one. */
export function ComparedHoldings({ holdings, period: { since, until } }: Props) {
  const [view, setView] = useKept<View>("compared view", "gain");
  const filter = { holding: holdings, since, until };
  const compared = useQuery({
    queryKey: ["compared", filter],
    queryFn: () => portfolioApi.compare(filter),
    placeholderData: keepPreviousData,
  });
  return (
    <>
      <Segments label="Show the holdings by" options={VIEWS} value={view} onChange={setView} />
      <ErrorNote error={compared.error} />
      <Handoff data={compared.data} outline={comparedOutline} error={compared.error}>
        {(data) => {
          const series: Series[] = data.map((item, index) => ({ key: `line${index}`, name: item.name, color: colorAt(index) }));
          const rows: Row[] = (data[0]?.points ?? []).map(({ date }, day) => ({
            date,
            ...Object.fromEntries(data.map((item, index) => [`line${index}`, item.points[day][view]])),
          }));
          if (!rows.length) return <p className="hint">Nothing was held in this period.</p>;
          return (
            <>
              <LineChart
                label={view === "gain" ? "Gain of each holding on what it cost" : "Worth of each holding"}
                rows={rows}
                series={series}
                percents={view === "gain"}
                waiting={compared.isPlaceholderData}
              />
              {view === "gain" && <p className="hint">How much more each one was worth than what you paid for it.</p>}
              <Table
                size="small"
                rows={data.map((item, index) => ({ ...item, color: colorAt(index) }))}
                rowKey={(item) => `${item.asset_type}:${item.ref}`}
                columns={[
                  {
                    label: "Name",
                    bare: true,
                    cell: (item) => (
                      <span className="with-dot">
                        <Dot color={item.color} />
                        {item.name}
                      </span>
                    ),
                  },
                  { label: "Worth", kind: "number", cell: (item) => rupees(item.period?.end_value) },
                  {
                    label: since || until ? "Gain in this period" : "Total gain",
                    kind: "number",
                    tone: (item) => tone(item.period?.gain),
                    cell: (item) => (
                      <>
                        {signedRupees(item.period?.gain)}
                        {item.period && <span className={`sub ${tone(item.period.gain)}`}>{percent(item.period.gain_ratio)}</span>}
                      </>
                    ),
                  },
                ]}
              />
            </>
          );
        }}
      </Handoff>
    </>
  );
}
