import { ChartLine } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type AssetType, type HoldingLine, portfolioApi } from "../api/portfolio";
import { LineChart, type Row, type Series } from "./LineChart";
import { linesOfHoldings, of } from "../lib/outlines";
import { useRange } from "./RangePicker";
import { Handoff } from "./Skeleton";
import { ErrorNote, Title } from "./ui";

type Props = {
  title: string;
  assetType?: AssetType;
  /** Another source for the lines, with a name that tells its data apart. */
  load?: (filter: { asset_type?: AssetType; since?: string; until?: string }) => Promise<HoldingLine[]>;
  name?: string;
};

/** One line per holding. */
export function HoldingLines({ title, assetType, load = portfolioApi.byHolding, name = "" }: Props) {
  const range = useRange();
  const filter = { asset_type: assetType, since: range.since, until: range.until };
  const lines = useQuery({
    queryKey: ["by-holding", name, filter],
    queryFn: () => load(filter),
    placeholderData: keepPreviousData,
  });
  if (lines.error) return <ErrorNote error={lines.error} />;
  const isLast = lines.isPlaceholderData;
  return (
    <Handoff data={lines.data} outline={of(linesOfHoldings, name, assetType)}>
      {(lines) => {
        // One holding is already the main graph. A period before the second one still needs its picker.
        if (lines.length < 2 && !range.since && !range.until) return null;
        const series: Series[] = lines.map((line, index) => ({
          key: `line${index}`,
          name: line.name,
          color: line.ref === null ? "var(--series-other)" : `var(--series-${index + 1})`,
        }));
        const rows: Row[] = (lines[0]?.points ?? []).map((point, day) => {
          const row: Row = { date: point.date };
          lines.forEach((line, index) => {
            row[`line${index}`] = line.points[day].value;
          });
          return row;
        });
        return (
          <section className="card">
            <div className="section-head">
              <Title icon={ChartLine}>{title}</Title>
              {range.picker}
            </div>
            {rows.length ? (
              <LineChart label={title} rows={rows} series={series} waiting={isLast} />
            ) : (
              <p className="hint">Nothing was held in this period.</p>
            )}
          </section>
        );
      }}
    </Handoff>
  );
}
