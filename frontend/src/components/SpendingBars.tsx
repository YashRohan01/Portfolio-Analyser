import type { SpendingPart } from "../api/entries";
import { rupees, share } from "../lib/format";
import { barColors } from "../lib/partColors";
import { Dot } from "./AccountCards";

type Props = {
  parts: SpendingPart[];
  /** Looks one part up in the list of transactions. */
  onShow?: (part: SpendingPart) => void;
  /** Parts that can't be looked up. */
  fixed?: (part: SpendingPart, index: number) => boolean;
  /** The colour of each bar, where the parts have one of their own. */
  colors?: (string | undefined)[];
  /** Two bars side by side where there is room. */
  wide?: boolean;
};

/** Where the money went, against the period before. */
export function SpendingBars({ parts, onShow, fixed, colors, wide }: Props) {
  const own = barColors(parts.map((part) => part.name));
  return (
    <ul className={wide ? "bars bars-wide" : "bars"}>
      {parts.map((part, index) => (
        <li key={`${part.ref}-${part.name}`}>
          <span className="bar-name">
            {colors?.[index] && <Dot color={colors[index]} />}
            {!onShow || fixed?.(part, index) || !Number(part.amount) ? (
              part.name
            ) : (
              <button type="button" className="text-button plain" onClick={() => onShow(part)}>
                {part.name}
              </button>
            )}
            <span className="sub">{Number(part.previous) ? `${rupees(part.previous)} before` : "nothing before"}</span>
          </span>
          <span className="num bar-value">{rupees(part.amount)}</span>
          <span className="num">{share(part.share)}</span>
          <span className="bar-track">
            {part.share > 0 && <i style={{ width: `${part.share * 100}%`, background: colors?.[index] ?? own[index] }} />}
          </span>
        </li>
      ))}
    </ul>
  );
}
