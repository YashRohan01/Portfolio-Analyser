import { Pencil, Trash2 } from "lucide-react";
import { Menu, type MenuItem } from "./Menu";

type Props = { of: string; onEdit?: () => void; onDelete: () => void; busy: boolean; more?: (MenuItem | false | null)[] };

/** The menu of one entry. Deleting has to be held. */
export function RowActions({ of, onEdit, onDelete, busy, more = [] }: Props) {
  return (
    <Menu
      label={`Actions for ${of}`}
      busy={busy}
      items={[
        onEdit && { label: "Edit", icon: Pencil, onSelect: onEdit },
        ...more,
        { label: "Hold to delete", icon: Trash2, onSelect: onDelete, hold: true },
      ]}
    />
  );
}
