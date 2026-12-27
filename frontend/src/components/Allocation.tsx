import { ChartBarBig } from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type AllocationGroup, portfolioApi, type Slice } from "../api/portfolio";
import { ASSET_NAMES } from "../lib/assets";
import { drawingOf } from "../lib/drawing";
import { rupees, share } from "../lib/format";
import { barColors } from "../lib/partColors";
import { Donut } from "./Donut";
import { Segments } from "./Segments";
import { allocationOutline, of } from "../lib/outlines";
import { Handoff } from "./Skeleton";
import { ErrorNote, Title } from "./ui";

type Groups = readonly { value: AllocationGroup; label: string }[];

const GROUPS: Groups = [
  { value: "asset_type", label: "Type" },
  { value: "category", label: "Category" },
  { value: "issuer", label: "Company" },
  { value: "holding", label: "Holding" },
];

type Props = {
  title?: string;
  start?: AllocationGroup;
  /** The ways to split it, where not all of them make sense or they have other names. */
  groups?: Groups;
  /** A ring with the largest parts, instead of a bar for every part. */
  ring?: boolean;
  /** Another source for the split, with a name that tells its data apart. */
  load?: () => Promise<Record<AllocationGroup, Slice[]>>;
  name?: unknown;
};

export function Allocation({
  title = "How it is spread",
  start = "asset_type",
  groups = GROUPS,
  ring,
  load = portfolioApi.allocation,
  name,
}: Props) {
  const [group, setGroup] = useState<AllocationGroup>(start);
  const allocation = useQuery({
    queryKey: ["allocation", name], // every split comes at once, so switching between them is instant
    queryFn: () => load(),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={ChartBarBig}>{title}</Title>
        <Segments label="Split by" options={groups} value={group} onChange={setGroup} />
      </div>
      <ErrorNote error={allocation.error} />
      <Handoff data={allocation.data} outline={of(allocationOutline, name)} error={allocation.error}>
        {(data) => {
          const slices = data[group].map((slice) => ({ ...slice, name: ASSET_NAMES[slice.name] ?? slice.name }));
          if (!ring) return <ShareBars slices={slices} />;
          return slices.length > 0 && <Donut slices={slices} label={title} />;
        }}
      </Handoff>
    </section>
  );
}

/** One bar for each part. The amounts can be left out where only the share matters. */
export function ShareBars({ slices, amounts = true }: { slices: Slice[]; amounts?: boolean }) {
  const colors = barColors(slices.map((slice) => slice.name));
  return (
    <ul key={drawingOf(slices)} className="bars">
      {slices.map((slice, index) => (
        <li key={slice.name}>
          <span className="bar-name">{slice.name}</span>
          {amounts ? <span className="num bar-value">{rupees(slice.value)}</span> : <span />}
          <span className="num">{share(slice.share)}</span>
          <span className="bar-track">
            <i style={{ width: `${Number(slice.share) * 100}%`, background: colors[index] }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
