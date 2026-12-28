import { Pencil, Trash2 } from "lucide-react";
import { Menu, type MenuItem } from "./Menu";

type Props = {
  of: string;
  onEdit?: () => void;
  /** Says what is edited when it is not this row itself. */
  editLabel?: string;
  /** Left out for what can't be deleted by itself. */
  onDelete?: () => void;
  /** Takes the place of `onDelete` where a dialog asks first, and deleting is held there. */
  onAskDelete?: () => void;
  /** Says what goes when it is more than this row. */
  deleteLabel?: string;
  busy?: boolean;
  more?: (MenuItem | false | null)[];
};

/** The menu of one entry. Deleting has to be held. */
export function RowActions({
  of,
  onEdit,
  editLabel = "Edit",
  onDelete,
  onAskDelete,
  deleteLabel = onAskDelete ? "Delete" : "Hold to delete",
  busy,
  more = [],
}: Props) {
  return (
    <Menu
      label={`Actions for ${of}`}
      busy={busy}
      items={[
        onEdit && { label: editLabel, icon: Pencil, onSelect: onEdit },
        ...more,
        onDelete && { label: deleteLabel, icon: Trash2, onSelect: onDelete, hold: true },
        onAskDelete && { label: deleteLabel, icon: Trash2, onSelect: onAskDelete, danger: true },
      ]}
    />
  );
}
