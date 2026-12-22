import type { SpendingPart } from "../api/entries";
import { rupees, share } from "../lib/format";

type Props = {
  parts: SpendingPart[];
  /** Looks one part up in the list of transactions. */
  onShow?: (part: SpendingPart) => void;
  /** Parts that can't be looked up. */
  fixed?: (part: SpendingPart, index: number) => boolean;
};

/** Where the money went, against the period before. */
export function SpendingBars({ parts, onShow, fixed }: Props) {
  return (
    <ul className="bars">
      {parts.map((part, index) => (
        <li key={`${part.ref}-${part.name}`}>
          <span className="bar-name">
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
          <span className="bar-track">{part.share > 0 && <i style={{ width: `${part.share * 100}%` }} />}</span>
        </li>
      ))}
    </ul>
  );
}
