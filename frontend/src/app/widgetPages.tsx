import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import type { EntryKind } from "../api/entries";
import { QuickAdd } from "./QuickAdd";
import { WidgetSetupPage } from "./WidgetSetupPage";

const KINDS: EntryKind[] = ["EXPENSE", "INCOME", "TRANSFER"];

/** The two pages that widgets open, each in a window of its own. Everything else is the app itself. */
export function widgetPageAt({ pathname, search }: Pick<Location, "pathname" | "search">): ReactNode {
  if (pathname === "/widget-setup") return <WidgetSetupPage />;
  if (pathname !== "/quick-add") return null;
  const asked = new URLSearchParams(search);
  const kind = KINDS.find((item) => item === asked.get("kind")) ?? "EXPENSE";
  return (
    // Some forms have links, though there is no other page here
    <MemoryRouter>
      <QuickAdd kind={kind} speak={asked.has("speak")} />
    </MemoryRouter>
  );
}
