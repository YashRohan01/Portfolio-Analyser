import { useQuery } from "@tanstack/react-query";
import { type HoldingContents, portfolioApi } from "../api/portfolio";
import { MUTUAL_FUND } from "../lib/assets";
import { counted } from "../lib/parts";
import { useSave } from "../lib/useSave";
import { HoldButton } from "./HoldButton";
import { Dialog, ErrorNote, Loading } from "./ui";

export type FundOrStock = { asset_type: string; ref: string; name: string };

const listed = ({ purchases, sales, sips }: HoldingContents) => {
  const parts = [purchases && counted(purchases, "purchase"), sales && counted(sales, "sale"), sips && counted(sips, "SIP")].filter(Boolean);
  return [parts.slice(0, -1).join(", "), parts.at(-1)].filter(Boolean).join(" and ");
};

/** A fund or stock is all its purchases and sales, so it says how many go before any of them does. */
export function DeleteHolding({ item: { asset_type, ref, name }, onClose }: { item: FundOrStock; onClose: () => void }) {
  const isFund = asset_type === MUTUAL_FUND;
  const contents = useQuery({
    queryKey: ["holding-contents", asset_type, ref],
    queryFn: () => (isFund ? portfolioApi.fundContents(ref) : portfolioApi.stockContents(ref)),
    staleTime: 0,
    retry: false,
  });
  const remove = useSave(
    () => (isFund ? portfolioApi.removeFund(ref) : portfolioApi.removeStock(ref)),
    onClose,
    `${name} deleted. You can undo this under Activity.`,
  );
  return (
    <Dialog title={`Delete ${name}`} onClose={onClose} narrow>
      <div className="stack">
        {contents.isPending && <Loading what="what belongs to it" />}
        <ErrorNote error={contents.error ?? remove.error} />
        {contents.data && (
          <>
            <p>
              This deletes <strong>{listed(contents.data)}</strong>. Their money goes back to your accounts as if they never happened, and
              it stops counting for your goals.
            </p>
            <p className="hint">Did you sell it? Then add a sale instead, so your gain stays. You can undo this under Activity.</p>
            <div>
              <HoldButton className="button button-danger" disabled={remove.isPending} onConfirm={() => remove.mutate(undefined)}>
                Hold to delete everything
              </HoldButton>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
