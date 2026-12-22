import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type AllocationGroup, portfolioApi } from "../api/portfolio";
import { ASSET_NAMES } from "../lib/assets";
import { rupees, share } from "../lib/format";
import { ErrorNote } from "./ui";

const GROUPS: { key: AllocationGroup; label: string }[] = [
  { key: "category", label: "Category" },
  { key: "issuer", label: "Fund house" },
  { key: "holding", label: "Holding" },
];

export function Allocation() {
  const [group, setGroup] = useState<AllocationGroup>("category");
  const allocation = useQuery({
    queryKey: ["allocation", group],
    queryFn: () => portfolioApi.allocation(group),
    placeholderData: keepPreviousData,
  });
  const slices = allocation.data?.slices ?? [];
  const largest = Number(slices[0]?.share ?? 1);
  return (
    <section>
      <div className="section-head">
        <h2>How it is spread</h2>
        <div className="segments" role="group" aria-label="Split by">
          {GROUPS.map((item) => (
            <button key={item.key} type="button" aria-pressed={group === item.key} onClick={() => setGroup(item.key)}>
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <ErrorNote error={allocation.error} />
      <ul className="bars">
        {slices.map((slice) => (
          <li key={slice.name}>
            <span className="bar-name">{ASSET_NAMES[slice.name] ?? slice.name}</span>
            <span className="bar-track">
              <i style={{ width: `${(Number(slice.share) / largest) * 100}%` }} />
            </span>
            <span className="num">{share(slice.share)}</span>
            <span className="num bar-value">{rupees(slice.value)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
