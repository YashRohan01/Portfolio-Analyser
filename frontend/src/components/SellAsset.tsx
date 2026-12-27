import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { assetsApi } from "../api/assets";
import { useAssetTypes } from "./AssetForm";
import { ClosingFields } from "./ClosingForm";
import { EntryFields } from "./EntryForm";
import { Form } from "./Form";
import { type Owned, OwnedPicker } from "./OwnedPicker";

/** Money out of one of the other assets: units sold, a part taken out, or a deposit closed, whichever fits it. */
export function SellAsset({ onClose }: { onClose: () => void }) {
  const [owned, setOwned] = useState<Owned | null>(null);
  const types = useAssetTypes();
  const asset = useQuery({ queryKey: ["asset", owned?.ref], queryFn: () => assetsApi.get(owned!.ref), enabled: !!owned });
  const kind = types.data?.find((item) => item.key === asset.data?.type);
  const ways = kind?.entry_kinds.filter((item) => item === "SELL" || item === "WITHDRAW") ?? [];
  return (
    <>
      <OwnedPicker kind="asset" value={owned} onChange={setOwned} />
      {owned && asset.data && kind ? (
        ways.length > 0 ? (
          <EntryFields key={owned.ref} asset={asset.data} kind={kind} only={ways} onClose={onClose} />
        ) : (
          <ClosingFields key={owned.ref} asset={asset.data} onClose={onClose} />
        )
      ) : (
        <Form
          submit="Save transaction"
          onSubmit={() => {}}
          busy={!!owned && !asset.error}
          blocked={!owned && "Pick what you sold first"}
          error={asset.error ?? types.error}
        />
      )}
    </>
  );
}
