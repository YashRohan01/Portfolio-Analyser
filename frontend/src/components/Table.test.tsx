import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { show } from "../test/render";
import { Table, type Column } from "./Table";

type Row = { id: number; name: string; units: string };
const rows: Row[] = [{ id: 1, name: "Axis", units: "12.5" }];
const name: Column<Row> = { label: "Fund", cell: (row) => row.name };
const units: Column<Row> = { label: "Units", cell: (row) => row.units };

test("a row says whether its details are open", async () => {
  show(<Table columns={[name, { ...units, brief: "value" }, { ...units, label: "NAV" }]} rows={rows} rowKey={(row) => row.id} />);
  const button = screen.getByRole("button", { name: /details/i });
  expect(button).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(button);
  expect(button).toHaveAttribute("aria-expanded", "true");
  expect(button.closest("tr")).toHaveClass("is-open");
});

test("a table with nothing to fold away has no such button", () => {
  show(<Table columns={[name, units]} rows={rows} rowKey={(row) => row.id} />);
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
