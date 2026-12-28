import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { type Edges, glideFrames, toClip } from "../lib/glide";

type Props<Value extends string> = {
  label: string;
  options: readonly { value: Value; label: ReactNode }[];
  value: Value;
  onChange: (value: Value) => void;
  /** Tabs switch what is shown below. A group changes a setting. */
  tabs?: boolean;
};
type LinksProps = {
  label: string;
  /** Pages, by their address. */
  options: readonly { value: string; label: ReactNode }[];
  value: string;
};

const DURATION = 340;
const BORDER = 1;

/** The pill glides to what is chosen: its front edge first, then its back edge. */
function usePill(value: string) {
  const track = useRef<HTMLDivElement>(null);
  // Two layers glide together: a grey one, and one a pixel smaller on top of it. What shows between them is the border.
  const line = useRef<HTMLSpanElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const resting = useRef<Edges | null>(null);
  const moving = useRef<{ animations: Animation[]; frames: Edges[] } | null>(null);

  const measure = (): Edges | null => {
    const chosen = track.current?.querySelector<HTMLElement>("[data-chosen]");
    if (!track.current || !chosen) return null;
    const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = chosen;
    return { left, top, right: track.current.clientWidth - left - width, bottom: track.current.clientHeight - top - height };
  };

  const rest = () => {
    resting.current = measure();
    if (!resting.current || !line.current || !pill.current) return;
    line.current.style.clipPath = toClip(resting.current);
    pill.current.style.clipPath = toClip(resting.current, BORDER);
  };

  useLayoutEffect(() => {
    const last = resting.current;
    let from = last;
    const now = moving.current;
    if (now && now.animations[0].playState === "running") {
      // Tapped again on the way: carry on from where the pill is
      const progress = Number(now.animations[0].effect?.getComputedTiming().progress ?? 1);
      from = now.frames[Math.round(progress * (now.frames.length - 1))];
    }
    for (const animation of now?.animations ?? []) animation.cancel();
    moving.current = null;
    rest();
    const to = resting.current;
    const isStill = matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (!from || !to || isStill || !line.current?.animate || !pill.current || (from.left === to.left && from.top === to.top)) return;
    const frames = glideFrames(from, to);
    moving.current = {
      frames,
      animations: [line.current, pill.current].map((layer, index) =>
        layer.animate(
          frames.map((edges) => ({ clipPath: toClip(edges, index * BORDER) })),
          { duration: DURATION },
        ),
      ),
    };
  }, [value]);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(rest);
    if (track.current) observer.observe(track.current);
    return () => observer.disconnect();
  }, []);

  const layers = (
    <>
      <span ref={line} className="pill pill-line" aria-hidden />
      <span ref={pill} className="pill" aria-hidden />
    </>
  );
  return { track, layers };
}

/** A row of choices. */
export function Segments<Value extends string>({ label, options, value, onChange, tabs }: Props<Value>) {
  const { track, layers } = usePill(value);
  return (
    <div ref={track} className={tabs ? "segments tabs" : "segments"} role={tabs ? "tablist" : "group"} aria-label={label}>
      {layers}
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role={tabs ? "tab" : undefined}
            aria-selected={tabs ? chosen : undefined}
            aria-pressed={tabs ? undefined : chosen}
            data-chosen={chosen || undefined}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** The same row, where each choice is a page with an address of its own. */
export function PageTabs({ label, options, value }: LinksProps) {
  const { track, layers } = usePill(value);
  return (
    <nav ref={track} className="segments tabs" aria-label={label}>
      {layers}
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Link key={option.value} to={option.value} aria-current={chosen ? "page" : undefined} data-chosen={chosen || undefined}>
            {option.label}
          </Link>
        );
      })}
    </nav>
  );
}
