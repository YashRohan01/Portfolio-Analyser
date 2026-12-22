import { Fragment, type ReactNode } from "react";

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
};

type Props<Row> = {
  columns: (Column<Row> | false | null | undefined)[];
  rows: Row[];
  rowKey: (row: Row) => string | number;
  rowClass?: (row: Row) => string;
  /** Room the table needs side by side. With less, each row becomes a small block, so nothing scrolls sideways. */
  size?: "small" | "medium" | "large";
  /** Something between two rows, before the first and after the last, such as a button to add one there. */
  between?: (above: Row | undefined, below: Row | undefined) => ReactNode;
};

const CELL = { number: "num", code: "num code", actions: "row-actions" };

export function Table<Row>({ columns, rows, rowKey, rowClass, size = "medium", between }: Props<Row>) {
  const shown = columns.filter((column): column is Column<Row> => !!column);
  const gap = (above: Row | undefined, below: Row | undefined) => {
    const content = between?.(above, below);
    return (
      content && (
        <tr className="between">
          <td colSpan={shown.length}>{content}</td>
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
              <th key={column.label} className={column.kind && CELL[column.kind].replace(" code", "")} aria-sort={column.sorted}>
                {column.head ?? (column.kind === "actions" ? <span className="visually-hidden">{column.label}</span> : column.label)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {between && gap(undefined, rows[0])}
          {rows.map((row, index) => (
            <Fragment key={rowKey(row)}>
              <tr className={rowClass?.(row)}>
                {shown.map((column) => (
                  <td
                    key={column.label}
                    className={[column.kind && CELL[column.kind], column.tone?.(row)].filter(Boolean).join(" ")}
                    data-label={column.bare || column.kind === "actions" ? undefined : column.label}
                  >
                    <div>{column.cell(row)}</div>
                  </td>
                ))}
              </tr>
              {between && gap(row, rows[index + 1])}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
