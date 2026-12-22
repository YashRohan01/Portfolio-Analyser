import { useQuery } from "@tanstack/react-query";
import { Building2 } from "lucide-react";
import { Link } from "react-router-dom";
import { fundsApi } from "../api/funds";
import { portfolioApi, type Slice } from "../api/portfolio";
import { share } from "../lib/format";
import { Donut } from "./Donut";
import { useAnalysis } from "./HoldingsPie";
import { Bone } from "./Skeleton";
import { ErrorNote, Title } from "./ui";

const SHOWN = 6;

/** "HDFC Bank Limited" is as clear without its last word, and fits beside its amount. */
const short = (name: string) => name.replace(/,? (Limited|Ltd\.?)$/i, "");

/** The largest ones by name and everything after them as one, from a list whose first page is enough. */
function withRest(items: { name: string; amount: number }[], whole: number): Slice[] {
  const known = items.filter((item) => item.amount > 0).slice(0, SHOWN);
  const rest = whole - known.reduce((sum, item) => sum + item.amount, 0);
  const all = rest > whole / 1000 ? [...known, { name: "Everything else", amount: rest }] : known;
  return all.map(({ name, amount }) => ({ name: short(name), value: String(amount), share: String(amount / whole) }));
}

const Largest = ({ slice }: { slice: Slice }) => (
  <>
    <strong>{share(slice.share)}</strong>
    <span className="sub">{slice.name}</span>
  </>
);

/** Which companies the money is in, one by one, whether a share was bought directly or sits inside a fund. */
export function SharePie() {
  const analysis = useAnalysis();
  const shares = useQuery({
    queryKey: ["inside", "largest shares"],
    queryFn: () => portfolioApi.inside({ group: "equity" }),
  });
  const whole = Number(analysis.data?.kinds.find((part) => part.name === "Equity")?.value ?? 0);
  const items = (shares.data?.items ?? []).map((item) => ({ name: item.name, amount: Number(item.value) }));
  const isPending = shares.isPending || analysis.isPending;
  return (
    <section className="card">
      <div className="section-head">
        <Title icon={Building2}>Shares by name</Title>
        <Link to="/analysis">See every share</Link>
      </div>
      <ErrorNote error={shares.error} />
      {isPending && <Bone height={12} />}
      {!isPending && whole > 0 && items.length > 0 && (
        <Donut slices={withRest(items, whole)} label="Shares by name" amounts middle={<Largest slice={withRest(items, whole)[0]} />} />
      )}
      {!isPending && !items.length && <p className="hint">You own no shares yet, directly or through a fund.</p>}
      {items.length > 0 && <p className="hint">Of your money in shares, also those inside your funds.</p>}
    </section>
  );
}

/** The same for one fund. */
export function FundSharePie({ scheme }: { scheme: string }) {
  const { data } = useQuery({
    queryKey: ["fund-holdings", scheme, "largest"],
    queryFn: () => fundsApi.holdings(scheme, {}),
    staleTime: 3_600_000,
  });
  if (!data?.items.length) return null;
  const slices = withRest(
    data.items.map((item) => ({ name: item.name, amount: item.weight })),
    100,
  );
  return (
    <section className="card">
      <Title icon={Building2}>Holdings by name</Title>
      <Donut slices={slices} label="Holdings by name" middle={<Largest slice={slices[0]} />} />
    </section>
  );
}
