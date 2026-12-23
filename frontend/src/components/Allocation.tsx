import { ChartBarBig } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type AllocationGroup, portfolioApi, type Slice } from "../api/portfolio";
import { ASSET_NAMES } from "../lib/assets";
import { drawingOf } from "../lib/drawing";
import { rupees, share } from "../lib/format";
import { barColors } from "../lib/partColors";
import { Donut } from "./Donut";
import { Segments } from "./Segments";
import { Bone } from "./Skeleton";
import { ErrorNote, Title } from "./ui";

const GROUPS = [
  { value: "asset_type", label: "Type" },
  { value: "category", label: "Category" },
  { value: "issuer", label: "Company" },
  { value: "holding", label: "Holding" },
] as const satisfies readonly { value: AllocationGroup; label: string }[];

type Props = {
  title?: string;
  start?: AllocationGroup;
  /** A ring with the largest parts, instead of a bar for every part. */
  ring?: boolean;
  /** Another source for the split, with a name that tells its data apart. */
  load?: () => Promise<Record<AllocationGroup, Slice[]>>;
  name?: unknown;
};

export function Allocation({ title = "How it is spread", start = "asset_type", ring, load = portfolioApi.allocation, name }: Props) {
  const [group, setGroup] = useState<AllocationGroup>(start);
  const allocation = useQuery({
    queryKey: ["allocation", name], // every split comes at once, so switching between them is instant
    queryFn: load,
  });
  const slices = (allocation.data?.[group] ?? []).map((slice) => ({ ...slice, name: ASSET_NAMES[slice.name] ?? slice.name }));
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={ChartBarBig}>{title}</Title>
        <Segments label="Split by" options={GROUPS} value={group} onChange={setGroup} />
      </div>
      <ErrorNote error={allocation.error} />
      {allocation.isPending && <Bone height={12} />}
      {ring && slices.length > 0 && <Donut slices={slices} label={title} />}
      {!ring && <ShareBars slices={slices} />}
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
