import { Shapes } from "lucide-react";
import { Link } from "react-router-dom";
import type { Paged, PageFilter } from "../api/client";
import type { RelatedFund } from "../api/funds";
import { crore, price } from "../lib/format";
import { usePages } from "./Pager";
import { Bone } from "./Skeleton";
import { Table } from "./Table";
import { ErrorNote, Title } from "./ui";

type Props = {
  title: string;
  of: string;
  load: (page: PageFilter) => Promise<Paged<RelatedFund>>;
  /** Shown when there are none. */
  none: string;
};

/** Other plans of a fund, or funds of the same kind. */
export function RelatedFunds({ title, of, load, none }: Props) {
  const funds = usePages(["related", title, of], load, { staleTime: 600_000, retry: false });
  const items = funds.data?.items ?? [];
  return (
    <section className="card">
      <Title icon={Shapes}>{title}</Title>
      <ErrorNote error={funds.error} />
      {funds.isPending && <Bone height={8} />}
      {funds.data?.total === 0 && <p className="hint">{none}</p>}
      {items.length > 0 && (
        <Table
          size="small"
          rows={items}
          rowKey={(item) => item.scheme_code}
          columns={[
            { label: "Fund", cell: (item) => <Link to={`/funds/${item.scheme_code}`}>{item.scheme_name}</Link>, bare: true },
            { label: "Latest NAV", cell: (item) => price(item.latest_nav), kind: "code" },
            items.some((item) => item.size_crore !== null) && { label: "Size", cell: (item) => crore(item.size_crore), kind: "number" },
            items.some((item) => item.expense_ratio !== null) && {
              label: "Expense ratio",
              cell: (item) => (item.expense_ratio === null ? "–" : `${item.expense_ratio}%`),
              kind: "number",
            },
          ]}
        />
      )}
      {funds.pager}
    </section>
  );
}
