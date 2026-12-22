import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type AssetType, portfolioApi } from "../api/portfolio";
import { LineChart, type Row, type Series } from "./LineChart";
import { RangePicker, sinceDate } from "./Performance";
import { ErrorNote } from "./ui";

/** One line per holding. */
export function HoldingLines({ title, assetType }: { title: string; assetType?: AssetType }) {
  const [years, setYears] = useState(0);
  const filter = { asset_type: assetType, since: sinceDate(years) };
  const lines = useQuery({
    queryKey: ["by-holding", filter],
    queryFn: () => portfolioApi.byHolding(filter),
    placeholderData: keepPreviousData,
  });
  if (lines.error) return <ErrorNote error={lines.error} />;
  if (!lines.data || lines.data.length < 2) return null; // one holding is already the main graph
  const series: Series[] = lines.data.map((line, index) => ({
    key: `line${index}`,
    name: line.name,
    color: line.ref === null ? "var(--series-other)" : `var(--series-${index + 1})`,
  }));
  const rows: Row[] = lines.data[0].points.map((point, day) => {
    const row: Row = { date: point.date };
    lines.data.forEach((line, index) => {
      row[`line${index}`] = line.points[day].value;
    });
    return row;
  });
  return (
    <section>
      <div className="section-head">
        <h2>{title}</h2>
        <RangePicker years={years} onChange={setYears} />
      </div>
      <LineChart label={title} rows={rows} series={series} />
    </section>
  );
}
