import { type AssetType, type Chosen, portfolioApi, type Summary } from "../api/portfolio";
import { ASSET_NAMES, INVESTMENT, MUTUAL_FUND, STOCK } from "../lib/assets";
import { useOwnedKinds } from "../lib/ownedKinds";
import { useKept } from "../lib/place";
import { HoldingsTable } from "./HoldingsTable";
import { Segments } from "./Segments";

type Part = { value: string; label: string; assetType?: AssetType; chosen?: Chosen };

const EVERYTHING: Part = { value: "all", label: "All" };

/** Everything held in one card: all of it first, then a part for each kind the user has. A new kind adds its part by itself. */
export function HoldingsByKind({ summary }: { summary: Summary }) {
  const [picked, setPicked] = useKept("holdings of", EVERYTHING.value);
  const { kinds } = useOwnedKinds();
  const own = ([MUTUAL_FUND, STOCK] as AssetType[])
    .filter((type) => summary.by_asset_type[type])
    .map((type): Part => ({ value: type, label: ASSET_NAMES[type], assetType: type }));
  const others = kinds.map(({ key, name }): Part => ({ value: key, label: name, assetType: INVESTMENT, chosen: { kind: [key] } }));
  const parts = [EVERYTHING, ...own, ...others];
  const { value, label, assetType, chosen } = parts.find((part) => part.value === picked) ?? EVERYTHING;
  return (
    <section className="card">
      {parts.length > 2 && <Segments tabs label="Kinds of holdings" options={parts} value={value} onChange={setPicked} />}
      <HoldingsTable
        key={value}
        remember={`${value} `}
        title={value === EVERYTHING.value ? "All holdings" : label}
        detailed={assetType !== INVESTMENT}
        assetType={assetType}
        load={chosen && ((filter) => portfolioApi.holdings({ ...filter, ...chosen }))}
        name={value}
      />
    </section>
  );
}
