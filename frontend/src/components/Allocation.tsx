import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { type AllocationGroup, portfolioApi } from "../api/portfolio";
import { ASSET_NAMES } from "../lib/assets";
import { rupees, share } from "../lib/format";
import { ErrorNote } from "./ui";

const GROUPS: { key: AllocationGroup; label: string }[] = [
  { key: "asset_type", label: "Type" },
  { key: "category", label: "Category" },
  { key: "issuer", label: "Company" },
  { key: "holding", label: "Holding" },
];

export function Allocation() {
  const [group, setGroup] = useState<AllocationGroup>("asset_type");
  const allocation = useQuery({
    queryKey: ["allocation", group],
    queryFn: () => portfolioApi.allocation(group),
    placeholderData: keepPreviousData,
  });
  const slices = allocation.data?.slices ?? [];
  return (
    <section className="card">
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
            <span className="num bar-value">{rupees(slice.value)}</span>
            <span className="num">{share(slice.share)}</span>
            <span className="bar-track">
              <i style={{ width: `${Number(slice.share) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
