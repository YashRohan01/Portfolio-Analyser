import type { CSSProperties } from "react";

/** Where the light rests in each group of the menu, in shares of the page's width and height. */
const PLACES: Record<string, [x: number, y: number]> = {
  Overview: [0.78, 0.06],
  Money: [0.3, 0.12],
  Investments: [0.92, 0.4],
  Analysis: [0.55, 0.02],
  Records: [0.12, 0.42],
};
const ELSEWHERE: [number, number] = [0.6, 0.25];

/**
 * A soft green light behind every page, seen through a sheet with the bars of the logo cut out of it. It glides to
 * another place when another group of the menu is opened. Only `transform` changes, so nothing is painted again, and
 * between two pages a phone has nothing to do.
 */
export function Backdrop({ group }: { group?: string }) {
  const [x, y] = PLACES[group ?? ""] ?? ELSEWHERE;
  return (
    <div className="backdrop" style={{ "--x": x, "--y": y } as CSSProperties} aria-hidden>
      <div className="backdrop-place">
        <div className="backdrop-light" />
      </div>
    </div>
  );
}
