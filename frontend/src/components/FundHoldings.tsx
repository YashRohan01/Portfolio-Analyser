import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError } from "../api/client";
import { fundsApi } from "../api/funds";
import { units } from "../lib/format";
import { Credit } from "./Insights";
import { Bone } from "./Skeleton";
import { Table } from "./Table";
import { Button, ErrorNote } from "./ui";

const FEW = 10;

/** "2026-11" as "November 2026". */
export const monthName = (month: string) => {
  const [year, number] = month.split("-").map(Number);
  return new Date(year, number - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
};

/** Everything one fund holds, from the list its fund house publishes each month. */
export function FundHoldings({ scheme }: { scheme: string }) {
  const [all, setAll] = useState(false);
  const inside = useQuery({
    queryKey: ["fund-portfolio", scheme],
    queryFn: () => fundsApi.portfolio(scheme),
    staleTime: 3_600_000,
    retry: false,
  });
  const missing = inside.error instanceof ApiError && inside.error.status === 404;
  const holdings = inside.data?.holdings.map((item, index) => ({ ...item, index })) ?? [];
  return (
    <section className="card">
      <div className="section-head">
        <h2>What this fund holds</h2>
        {inside.data && (
          <span className="hint">
            {holdings.length} holdings, {monthName(inside.data.month)}
          </span>
        )}
      </div>
      {inside.isPending && <Bone height={12} />}
      {missing ? <p className="hint">No list of holdings is published for this fund.</p> : <ErrorNote error={inside.error} />}
      {inside.data && (
        <>
          <Table
            size="small"
            rows={all ? holdings : holdings.slice(0, FEW)}
            rowKey={(item) => item.index}
            columns={[
              {
                label: "Name",
                cell: (item) => (
                  <>
                    {item.name}
                    <span className="sub">{item.industry ?? item.asset}</span>
                  </>
                ),
                bare: true,
              },
              { label: "Company size", cell: (item) => (item.cap ? item.cap[0].toUpperCase() + item.cap.slice(1) : "–") },
              { label: "Share of the fund", cell: (item) => `${units(item.weight)}%`, kind: "number" },
            ]}
          />
          {holdings.length > FEW && (
            <div className="actions">
              <Button onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${holdings.length}`}</Button>
            </div>
          )}
          <p className="hint">
            <Credit name={inside.data.credit.replace(/^Data: /, "")} url={inside.data.credit_url} />
          </p>
        </>
      )}
    </section>
  );
}
