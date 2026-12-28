import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { assetsApi } from "../api/assets";
import type { Id } from "../api/client";
import { INVESTMENT, tradesLink } from "../lib/assets";
import { useSave } from "../lib/useSave";
import { AssetForm } from "./AssetForm";
import { DeleteHolding, type FundOrStock } from "./DeleteHolding";
import { LoadFirst } from "./LoadFirst";
import { RowActions } from "./RowActions";
import { ErrorNote } from "./ui";

/** Editing and deleting something that is held, wherever it is listed. */
export function useHoldingActions() {
  const navigate = useNavigate();
  const [editing, setEditing] = useState<Id | null>(null);
  const [deleting, setDeleting] = useState<FundOrStock | null>(null);
  const remove = useSave(
    ({ ref }: FundOrStock) => assetsApi.remove(ref),
    undefined,
    ({ name }) => `${name} deleted. You can undo this under Activity.`,
  );
  return {
    actions: (item: FundOrStock) =>
      item.asset_type === INVESTMENT ? (
        <RowActions of={item.name} onEdit={() => setEditing(item.ref)} onDelete={() => remove.mutate(item)} busy={remove.isPending} />
      ) : (
        <RowActions
          of={item.name}
          editLabel="Edit transactions"
          onEdit={() => navigate(tradesLink(item.asset_type, item.ref))}
          onAskDelete={() => setDeleting(item)}
        />
      ),
    dialogs: (
      <>
        <ErrorNote reveal error={remove.error} />
        {editing && (
          <LoadFirst title="Edit details" of={["asset", editing]} load={() => assetsApi.get(editing)} onClose={() => setEditing(null)}>
            {(asset) => <AssetForm existing={asset} onClose={() => setEditing(null)} />}
          </LoadFirst>
        )}
        {deleting && <DeleteHolding item={deleting} onClose={() => setDeleting(null)} />}
      </>
    ),
  };
}
