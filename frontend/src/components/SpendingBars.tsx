import { useState } from "react";
import type { SpendingPart } from "../api/entries";
import { rupees, share } from "../lib/format";
import { barColors } from "../lib/partColors";
import { Dot } from "./AccountCards";
import { CategoryMark } from "./CategoryChoices";

type Props = {
  parts: SpendingPart[];
  /** Looks one part up in the list of transactions. The parts it is inside of come after it. */
  onShow?: (part: SpendingPart, ...inside: SpendingPart[]) => void;
  /** Parts that can't be looked up. */
  fixed?: (part: SpendingPart, index: number) => boolean;
  /** The colour of each bar, where the parts have one of their own. */
  colors?: (string | undefined)[];
  /** Two bars side by side where there is room. */
  wide?: boolean;
  /** Whether these are categories, which have a picture. */
  pictures?: boolean;
};

/** What the server calls payments of which only the main category is known. */
const NO_PART = "No subcategory";

/** Where the money went, against the period before. */
export function SpendingBars({ parts, onShow, fixed, colors, wide, pictures }: Props) {
  const own = barColors(parts.map((part) => part.name));
  const [open, setOpen] = useState<string[]>([]);
  return (
    <ul className={wide ? "bars bars-wide" : "bars"}>
      {parts.map((part, index) => (
        <li key={`${part.ref}-${part.name}`}>
          <span className="bar-name">
            {pictures && <CategoryMark id={part.ref} />}
            {colors?.[index] && <Dot color={colors[index]} />}
            {!onShow || fixed?.(part, index) || !Number(part.amount) ? (
              part.name
            ) : (
              <button type="button" className="text-button plain" onClick={() => onShow(part)}>
                {part.name}
              </button>
            )}
            <span className="sub">
              {Number(part.previous) ? `${rupees(part.previous)} before` : "nothing before"}
              {part.parts?.length > 0 && (
                <>
                  {" · "}
                  <button
                    type="button"
                    className="text-button"
                    aria-expanded={open.includes(part.name)}
                    aria-label={`${open.includes(part.name) ? "Hide" : "Show"} details of ${part.name}`}
                    onClick={() =>
                      setOpen(open.includes(part.name) ? open.filter((name) => name !== part.name) : [...open, part.name])
                    }
                  >
                    {open.includes(part.name) ? "Hide details" : "Show details"}
                  </button>
                </>
              )}
            </span>
          </span>
          <span className="num bar-value">{rupees(part.amount)}</span>
          <span className="num">{share(part.share)}</span>
          <span className="bar-track">
            {part.share > 0 && <i style={{ width: `${part.share * 100}%`, background: colors?.[index] ?? own[index] }} />}
          </span>
          {open.includes(part.name) && (
            <div className="bars-inside">
              <SpendingBars
                pictures
                parts={part.parts}
                onShow={onShow && ((inner, ...inside) => onShow(inner, ...inside, part))}
                fixed={(inner) => inner.name === NO_PART}
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
