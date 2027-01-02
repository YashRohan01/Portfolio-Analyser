import { ChevronDown } from "lucide-react";
import { Fragment, type ReactNode, useCallback, useState } from "react";

export type Column<Row> = {
  /** Shown above the column, and beside each value when the row is stacked on a narrow screen. */
  label: string;
  cell: (row: Row) => ReactNode;
  /** Replaces the plain label, for example with a sort button. */
  head?: ReactNode;
  sorted?: "ascending" | "descending";
  /** "code" is for exact figures such as NAVs, units and dates in a ledger. */
  kind?: "number" | "code" | "actions";
  tone?: (row: Row) => string;
  /** Leaves the label out where the value speaks for itself. */
  bare?: boolean;
  /** Stays in view when the row is folded on a narrow screen: under the name on the left, or as the main figure on the right. */
  brief?: "under" | "value";
  /** Left out of a large table that has little room for its columns, "first" before "next". Stacked rows have it again. */
  spare?: "first" | "next" | false;
};

type Props<Row> = {
  columns: (Column<Row> | false | null | undefined)[];
  rows: Row[];
  rowKey: (row: Row) => string | number;
  rowClass?: (row: Row) => string;
  /** Room the table needs side by side. With less, each row becomes a small block, so nothing scrolls sideways. */
  size?: "small" | "medium" | "large";
  /** The row somebody was led to. It is framed, open and in view. */
  marked?: string | number;
  /** Something between two rows, before the first and after the last, such as a button to add one there. */
  between?: (above: Row | undefined, below: Row | undefined) => ReactNode;
};

const CELL = { number: "num", code: "num code", actions: "row-actions" };

export function Table<Row>({ columns, rows, rowKey, rowClass, size = "medium", marked, between }: Props<Row>) {
  const shown = columns.filter((column): column is Column<Row> => !!column);
  const [open, setOpen] = useState<ReadonlySet<string | number>>(() => new Set(marked === undefined ? [] : [marked]));
  const reveal = useCallback((row: HTMLElement | null) => row?.scrollIntoView?.({ block: "center" }), []);
  const name = shown.find((column) => column.bare) ?? shown[0];
  const isBrief = shown.some((column) => column.brief);
  const canOpen = isBrief && shown.some((column) => column !== name && !column.brief);
  const toggle = (key: string | number) => {
    const next = new Set(open);
    if (!next.delete(key)) next.add(key);
    setOpen(next);
  };
  const place = (column: Column<Row>) => isBrief && (column === name ? "cell-name" : column.brief ? `cell-${column.brief}` : "cell-more");
  const gap = (above: Row | undefined, below: Row | undefined) => {
    const content = between?.(above, below);
    return (
      content && (
        <tr className="between">
          <td colSpan={shown.length + (canOpen ? 1 : 0)}>{content}</td>
        </tr>
      )
    );
  };
  return (
    <div className={`table table-${size}`}>
      <table>
        <thead>
          <tr>
            {shown.map((column) => (
              <th
                key={column.label}
                className={
                  [column.kind && CELL[column.kind].replace(" code", ""), column.spare && `cell-spare-${column.spare}`]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                aria-sort={column.sorted}
              >
                {column.head ?? (column.kind === "actions" ? <span className="visually-hidden">{column.label}</span> : column.label)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {between && gap(undefined, rows[0])}
          {rows.map((row, index) => (
            <Fragment key={rowKey(row)}>
              <tr
                ref={rowKey(row) === marked ? reveal : undefined}
                aria-current={rowKey(row) === marked || undefined}
                className={[isBrief && "brief", open.has(rowKey(row)) && "is-open", rowKey(row) === marked && "chosen", rowClass?.(row)]
                  .filter(Boolean)
                  .join(" ")}
              >
                {shown.map((column) => (
                  <td
                    key={column.label}
                    className={[
                      column.kind && CELL[column.kind],
                      column.tone?.(row),
                      place(column),
                      column.spare && `cell-spare-${column.spare}`,
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    data-label={column.bare || column.kind === "actions" ? undefined : column.label}
                  >
                    <div>{column.cell(row)}</div>
                  </td>
                ))}
                {canOpen && (
                  <td className="cell-toggle">
                    <button
                      type="button"
                      className="icon-button"
                      aria-label="Show details"
                      aria-expanded={open.has(rowKey(row))}
                      onClick={() => toggle(rowKey(row))}
                    >
                      <ChevronDown size={18} aria-hidden />
                    </button>
                  </td>
                )}
              </tr>
              {between && gap(row, rows[index + 1])}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
