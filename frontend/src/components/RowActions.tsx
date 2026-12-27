import { Pencil, Trash2 } from "lucide-react";
import { Menu, type MenuItem } from "./Menu";

type Props = {
  of: string;
  onEdit?: () => void;
  /** Left out for what can't be deleted by itself. */ onDelete?: () => void;
  /** Says what goes when it is more than this row. */
  deleteLabel?: string;
  busy: boolean;
  more?: (MenuItem | false | null)[];
};

/** The menu of one entry. Deleting has to be held. */
export function RowActions({ of, onEdit, onDelete, deleteLabel = "Hold to delete", busy, more = [] }: Props) {
  return (
    <Menu
      label={`Actions for ${of}`}
      busy={busy}
      items={[
        onEdit && { label: "Edit", icon: Pencil, onSelect: onEdit },
        ...more,
        onDelete && { label: deleteLabel, icon: Trash2, onSelect: onDelete, hold: true },
      ]}
    />
  );
}
